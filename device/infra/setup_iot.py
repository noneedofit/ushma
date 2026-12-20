"""Create PC1's AWS resources for Ushma (safe to run again).

  python infra/setup_iot.py            # from the device/ folder

Creates, in ap-south-1:
  - DynamoDB `ushma-readings` (PK babyId, SK ts, stream NEW_IMAGE for PC2's
    alert Lambda), only if it does not exist yet
  - IoT policy `ushma-device-policy`: connect as ushma-*, publish ushma/readings/*
  - IoT things `ushma-sim` and `ushma-esp32`, each with its own certificate
    (saved to device/certs/, which git ignores)
  - IAM role `ushma-ingest-lambda-role` and Lambda `ushma-ingest-readings`
  - IoT rule `ushma_readings_ingest`: ushma/readings/+ -> the Lambda
    (rule names cannot contain '-', so this one uses '_')
and writes device/config.local.json for the simulator and firmware script.

Needs AWS credentials (env vars, or `aws configure` / ~/.aws/credentials).
"""

import argparse
import io
import json
import sys
import time
import urllib.request
import zipfile
from pathlib import Path

import boto3
from botocore.exceptions import ClientError

DEVICE_DIR = Path(__file__).resolve().parent.parent
CERT_DIR = DEVICE_DIR / "certs"
CONFIG_PATH = DEVICE_DIR / "config.local.json"
LAMBDA_SRC = DEVICE_DIR / "lambda" / "ingest_readings.py"

READINGS_TABLE = "ushma-readings"
POLICY_NAME = "ushma-device-policy"
THINGS = {"simulator": "ushma-sim", "esp32": "ushma-esp32"}
ROLE_NAME = "ushma-ingest-lambda-role"
FUNCTION_NAME = "ushma-ingest-readings"
RULE_NAME = "ushma_readings_ingest"
RULE_SQL = "SELECT *, topic(3) AS topicBabyId FROM 'ushma/readings/+'"
ROOT_CA_URL = "https://www.amazontrust.com/repository/AmazonRootCA1.pem"
TAGS = {"project": "ushma", "owner": "pc1-device"}


def log(msg):
    print(msg, flush=True)


def _code(exc):
    return exc.response["Error"]["Code"]


# ------------------------------------------------------------------ DynamoDB
def ensure_readings_table(ddb):
    try:
        desc = ddb.describe_table(TableName=READINGS_TABLE)["Table"]
        stream = desc.get("StreamSpecification", {}).get("StreamEnabled")
        log(f"table {READINGS_TABLE}: exists (stream {'on' if stream else 'OFF - PC2 needs it'})")
        return
    except ClientError as exc:
        if _code(exc) != "ResourceNotFoundException":
            raise
    ddb.create_table(
        TableName=READINGS_TABLE,
        AttributeDefinitions=[
            {"AttributeName": "babyId", "AttributeType": "S"},
            {"AttributeName": "ts", "AttributeType": "S"},
        ],
        KeySchema=[
            {"AttributeName": "babyId", "KeyType": "HASH"},
            {"AttributeName": "ts", "KeyType": "RANGE"},
        ],
        BillingMode="PAY_PER_REQUEST",
        StreamSpecification={"StreamEnabled": True, "StreamViewType": "NEW_IMAGE"},
        Tags=[{"Key": k, "Value": v} for k, v in TAGS.items()],
    )
    ddb.get_waiter("table_exists").wait(TableName=READINGS_TABLE)
    log(f"table {READINGS_TABLE}: created")


def table_arn(ddb):
    return ddb.describe_table(TableName=READINGS_TABLE)["Table"]["TableArn"]


# ----------------------------------------------------------------------- IoT
def ensure_policy(iot, region, account):
    doc = {
        "Version": "2012-10-17",
        "Statement": [
            {
                "Effect": "Allow",
                "Action": "iot:Connect",
                "Resource": f"arn:aws:iot:{region}:{account}:client/ushma-*",
            },
            {
                "Effect": "Allow",
                "Action": "iot:Publish",
                "Resource": f"arn:aws:iot:{region}:{account}:topic/ushma/readings/*",
            },
        ],
    }
    try:
        iot.create_policy(policyName=POLICY_NAME, policyDocument=json.dumps(doc))
        log(f"policy {POLICY_NAME}: created")
    except ClientError as exc:
        if _code(exc) != "ResourceAlreadyExistsException":
            raise
        log(f"policy {POLICY_NAME}: exists")


def ensure_thing(iot, thing):
    """Create the thing and, if we have no cert on disk for it, a new cert."""
    try:
        iot.create_thing(thingName=thing)
        log(f"thing {thing}: created")
    except ClientError as exc:
        if _code(exc) != "ResourceAlreadyExistsException":
            raise
        log(f"thing {thing}: exists")

    cert_file = CERT_DIR / f"{thing}.cert.pem"
    key_file = CERT_DIR / f"{thing}.private.key"
    arn_file = CERT_DIR / f"{thing}.cert.arn"
    cert_arn = None
    if cert_file.is_file() and key_file.is_file() and arn_file.is_file():
        cert_arn = arn_file.read_text().strip()
        try:
            status = iot.describe_certificate(certificateId=cert_arn.rsplit("/", 1)[-1])
            if status["certificateDescription"]["status"] != "ACTIVE":
                raise LookupError("inactive")
            log(f"  cert for {thing}: already on disk and active")
        except (ClientError, LookupError) as exc:
            if isinstance(exc, ClientError) and _code(exc) != "ResourceNotFoundException":
                raise
            # The files are from a cert that was deleted or deactivated (or
            # from another account): make a fresh one instead of crashing.
            log(f"  cert for {thing}: the one on disk is gone from AWS, making a new one")
            cert_arn = None
    if cert_arn is None:
        resp = iot.create_keys_and_certificate(setAsActive=True)
        cert_arn = resp["certificateArn"]
        CERT_DIR.mkdir(exist_ok=True)
        cert_file.write_text(resp["certificatePem"])
        key_file.write_text(resp["keyPair"]["PrivateKey"])
        arn_file.write_text(cert_arn)
        log(f"  cert for {thing}: created ({resp['certificateId'][:10]}...)")

    iot.attach_policy(policyName=POLICY_NAME, target=cert_arn)
    iot.attach_thing_principal(thingName=thing, principal=cert_arn)
    return {
        "thingName": thing,
        "clientIdPrefix": thing,
        "certFile": f"certs/{cert_file.name}",
        "keyFile": f"certs/{key_file.name}",
    }


def ensure_root_ca():
    path = CERT_DIR / "AmazonRootCA1.pem"
    if not path.is_file():
        CERT_DIR.mkdir(exist_ok=True)
        with urllib.request.urlopen(ROOT_CA_URL, timeout=30) as resp:
            path.write_bytes(resp.read())
        log("root CA: downloaded")
    return "certs/AmazonRootCA1.pem"


# -------------------------------------------------------------------- Lambda
def ensure_role(iam, readings_arn):
    trust = {
        "Version": "2012-10-17",
        "Statement": [{
            "Effect": "Allow",
            "Principal": {"Service": "lambda.amazonaws.com"},
            "Action": "sts:AssumeRole",
        }],
    }
    try:
        role = iam.create_role(
            RoleName=ROLE_NAME,
            AssumeRolePolicyDocument=json.dumps(trust),
            Description="Ushma PC1: write IoT readings to DynamoDB",
            Tags=[{"Key": k, "Value": v} for k, v in TAGS.items()],
        )["Role"]
        created = True
        log(f"role {ROLE_NAME}: created")
    except ClientError as exc:
        if _code(exc) != "EntityAlreadyExists":
            raise
        role = iam.get_role(RoleName=ROLE_NAME)["Role"]
        created = False
        log(f"role {ROLE_NAME}: exists")

    iam.attach_role_policy(
        RoleName=ROLE_NAME,
        PolicyArn="arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole",
    )
    iam.put_role_policy(
        RoleName=ROLE_NAME,
        PolicyName="ushma-write-readings",
        PolicyDocument=json.dumps({
            "Version": "2012-10-17",
            "Statement": [{"Effect": "Allow", "Action": "dynamodb:PutItem", "Resource": readings_arn}],
        }),
    )
    return role["Arn"], created


def lambda_zip():
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.write(LAMBDA_SRC, "ingest_readings.py")
    return buf.getvalue()


def ensure_function(lam, role_arn, role_is_new):
    code = lambda_zip()
    try:
        arn = lam.get_function(FunctionName=FUNCTION_NAME)["Configuration"]["FunctionArn"]
        lam.update_function_code(FunctionName=FUNCTION_NAME, ZipFile=code)
        log(f"lambda {FUNCTION_NAME}: code updated")
        return arn
    except ClientError as exc:
        if _code(exc) != "ResourceNotFoundException":
            raise

    # A brand-new IAM role takes a few seconds before Lambda can assume it.
    for attempt in range(10):
        try:
            arn = lam.create_function(
                FunctionName=FUNCTION_NAME,
                Runtime="python3.13",
                Role=role_arn,
                Handler="ingest_readings.handler",
                Code={"ZipFile": code},
                Timeout=10,
                MemorySize=128,
                Environment={"Variables": {"READINGS_TABLE": READINGS_TABLE}},
                Description="Ushma PC1: IoT reading -> ushma-readings",
                Tags=TAGS,
            )["FunctionArn"]
            log(f"lambda {FUNCTION_NAME}: created")
            return arn
        except ClientError as exc:
            if _code(exc) == "InvalidParameterValueException" and attempt < 9:
                if attempt == 0:
                    log("  waiting for the IAM role to propagate...")
                time.sleep(5)
                continue
            raise
    raise RuntimeError("unreachable")


def ensure_rule(iot, lam, function_arn, region, account):
    rule_arn = f"arn:aws:iot:{region}:{account}:rule/{RULE_NAME}"
    try:
        lam.add_permission(
            FunctionName=FUNCTION_NAME,
            StatementId="ushma-iot-invoke",
            Action="lambda:InvokeFunction",
            Principal="iot.amazonaws.com",
            SourceArn=rule_arn,
            SourceAccount=account,
        )
    except ClientError as exc:
        if _code(exc) != "ResourceConflictException":
            raise

    payload = {
        "sql": RULE_SQL,
        "description": "Ushma PC1: every reading to ushma-ingest-readings",
        "awsIotSqlVersion": "2016-03-23",
        "ruleDisabled": False,
        "actions": [{"lambda": {"functionArn": function_arn}}],
    }
    try:
        iot.create_topic_rule(ruleName=RULE_NAME, topicRulePayload=payload)
        log(f"rule {RULE_NAME}: created")
    except ClientError as exc:
        if _code(exc) != "ResourceAlreadyExistsException":
            raise
        iot.replace_topic_rule(ruleName=RULE_NAME, topicRulePayload=payload)
        log(f"rule {RULE_NAME}: updated")


# ---------------------------------------------------------------------- main
def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--region", default="ap-south-1")
    p.add_argument("--profile", default=None, help="AWS profile name, if not the default")
    args = p.parse_args(argv)

    session = boto3.Session(profile_name=args.profile, region_name=args.region)
    try:
        account = session.client("sts").get_caller_identity()["Account"]
    except Exception as exc:  # noqa: BLE001 - show a plain message for missing creds
        sys.exit(f"No usable AWS credentials ({exc}). See device/README.md, 'AWS setup'.")
    log(f"account {account}, region {args.region}")

    ddb, iot = session.client("dynamodb"), session.client("iot")
    iam, lam = session.client("iam"), session.client("lambda")

    ensure_readings_table(ddb)
    ensure_policy(iot, args.region, account)
    devices = {role: ensure_thing(iot, thing) for role, thing in THINGS.items()}
    ca_file = ensure_root_ca()
    endpoint = iot.describe_endpoint(endpointType="iot:Data-ATS")["endpointAddress"]

    role_arn, role_is_new = ensure_role(iam, table_arn(ddb))
    function_arn = ensure_function(lam, role_arn, role_is_new)
    ensure_rule(iot, lam, function_arn, args.region, account)

    config = {"region": args.region, "endpoint": endpoint, "caFile": ca_file, **devices}
    CONFIG_PATH.write_text(json.dumps(config, indent=2) + "\n", encoding="utf-8")
    log(f"\nwrote {CONFIG_PATH.relative_to(DEVICE_DIR.parent)}")
    log(f"IoT endpoint: {endpoint}")
    log("next: python simulator/simulate.py --only B01 --rounds 2   (smoke test, RUNBOOK.md step 3)")


if __name__ == "__main__":
    main()
