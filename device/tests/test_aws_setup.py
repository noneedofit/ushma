"""Runs setup_iot.py, make_firmware_secrets.py and teardown_iot.py against
moto's fake AWS, so we know the boto3 calls line up before touching a real
account."""

import json

import boto3
import pytest
from moto import mock_aws

import make_firmware_secrets
import setup_iot
import teardown_iot

REGION = "ap-south-1"


@pytest.fixture
def fake_aws(tmp_path, monkeypatch):
    monkeypatch.setenv("AWS_ACCESS_KEY_ID", "testing")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "testing")
    monkeypatch.delenv("AWS_PROFILE", raising=False)
    monkeypatch.setenv("MOTO_IAM_LOAD_MANAGED_POLICIES", "true")
    device = tmp_path / "device"
    certs = device / "certs"
    device.mkdir()
    for mod in (setup_iot, teardown_iot):
        monkeypatch.setattr(mod, "CERT_DIR", certs)
        monkeypatch.setattr(mod, "CONFIG_PATH", device / "config.local.json")
    monkeypatch.setattr(setup_iot, "DEVICE_DIR", device)

    def fake_root_ca():
        certs.mkdir(exist_ok=True)
        (certs / "AmazonRootCA1.pem").write_text("-----BEGIN CERTIFICATE-----\nfake\n-----END CERTIFICATE-----\n")
        return "certs/AmazonRootCA1.pem"

    monkeypatch.setattr(setup_iot, "ensure_root_ca", fake_root_ca)
    monkeypatch.setattr(setup_iot.time, "sleep", lambda _s: None)
    with mock_aws():
        yield device


def test_setup_is_idempotent_and_teardown_cleans_up(fake_aws, monkeypatch):
    device = fake_aws
    setup_iot.main(["--region", REGION])
    first_cert = (device / "certs" / "ushma-esp32.cert.arn").read_text()
    setup_iot.main(["--region", REGION])  # second run must not fail or re-cert
    assert (device / "certs" / "ushma-esp32.cert.arn").read_text() == first_cert

    cfg = json.loads((device / "config.local.json").read_text())
    assert cfg["region"] == REGION and cfg["endpoint"]
    assert cfg["simulator"]["certFile"] == "certs/ushma-sim.cert.pem"
    assert cfg["esp32"]["clientIdPrefix"] == "ushma-esp32"

    iot = boto3.client("iot", region_name=REGION)
    rule = iot.get_topic_rule(ruleName="ushma_readings_ingest")["rule"]
    assert rule["sql"] == setup_iot.RULE_SQL
    assert rule["actions"][0]["lambda"]["functionArn"].endswith(":ushma-ingest-readings")
    for thing in ("ushma-sim", "ushma-esp32"):
        assert len(iot.list_thing_principals(thingName=thing)["principals"]) == 1
    policy = json.loads(iot.get_policy(policyName="ushma-device-policy")["policyDocument"])
    assert policy["Statement"][1]["Resource"].endswith(":topic/ushma/readings/*")

    table = boto3.client("dynamodb", region_name=REGION).describe_table(TableName="ushma-readings")["Table"]
    assert table["StreamSpecification"]["StreamEnabled"] is True
    fn = boto3.client("lambda", region_name=REGION).get_function(FunctionName="ushma-ingest-readings")
    assert fn["Configuration"]["Handler"] == "ingest_readings.handler"

    # firmware secrets from the generated config
    secrets = device / "firmware" / "ushma_esp32" / "secrets.h"
    secrets.parent.mkdir(parents=True)
    monkeypatch.setattr(make_firmware_secrets, "DEVICE_DIR", device)
    monkeypatch.setattr(make_firmware_secrets, "CONFIG_PATH", device / "config.local.json")
    monkeypatch.setattr(make_firmware_secrets, "SECRETS_PATH", secrets)
    monkeypatch.setenv("USHMA_WIFI_PASSWORD", 'pa"ss')
    make_firmware_secrets.main(["--wifi-ssid", "Hotspot", "--baby-id", "B04"])
    monkeypatch.delenv("USHMA_WIFI_PASSWORD")
    make_firmware_secrets.main([])  # keeps Wi-Fi and baby id
    text = secrets.read_text()
    assert '#define BABY_ID "B04"' in text and '#define WIFI_PASSWORD "pa\\"ss"' in text
    assert "BEGIN RSA PRIVATE KEY" in text and cfg["endpoint"] in text

    teardown_iot.main(["--region", REGION, "--yes"])
    assert iot.list_things()["things"] == []
    assert iot.list_policies()["policies"] == []
    assert not (device / "config.local.json").exists()
    # the shared table stays
    boto3.client("dynamodb", region_name=REGION).describe_table(TableName="ushma-readings")


def test_rerun_after_cert_deleted_in_aws_makes_a_new_one(fake_aws):
    device = fake_aws
    setup_iot.main(["--region", REGION])
    arn_file = device / "certs" / "ushma-sim.cert.arn"
    old_arn = arn_file.read_text()
    iot = boto3.client("iot", region_name=REGION)
    old_id = old_arn.rsplit("/", 1)[-1]
    iot.detach_thing_principal(thingName="ushma-sim", principal=old_arn)
    iot.detach_policy(policyName="ushma-device-policy", target=old_arn)
    iot.update_certificate(certificateId=old_id, newStatus="INACTIVE")
    iot.delete_certificate(certificateId=old_id)

    setup_iot.main(["--region", REGION])  # must not crash on the stale files
    new_arn = arn_file.read_text()
    assert new_arn != old_arn
    assert iot.list_thing_principals(thingName="ushma-sim")["principals"] == [new_arn]


def test_defaults_match_the_shared_contract(fake_aws):
    assert setup_iot.READINGS_TABLE == "ushma-readings"
    assert "FROM 'ushma/readings/+'" in setup_iot.RULE_SQL
    setup_iot.main([])  # no --region: must default to Mumbai
    cfg = json.loads((fake_aws / "config.local.json").read_text())
    assert cfg["region"] == "ap-south-1" and ".iot.ap-south-1." in cfg["endpoint"]
    key = boto3.client("dynamodb", region_name="ap-south-1").describe_table(
        TableName="ushma-readings")["Table"]["KeySchema"]
    assert key == [{"AttributeName": "babyId", "KeyType": "HASH"},
                   {"AttributeName": "ts", "KeyType": "RANGE"}]
