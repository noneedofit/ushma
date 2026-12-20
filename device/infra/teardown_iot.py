"""Delete what setup_iot.py made, except the shared `ushma-readings` table.

  python infra/teardown_iot.py --yes      # from the device/ folder

Removes the IoT rule, the ingest Lambda and its role, both things, their
certificates (in AWS and in device/certs/), the IoT policy and
device/config.local.json. Leaves `ushma-readings` alone: PC2 and PC3 use it.
"""

import argparse
import sys

import boto3
from botocore.exceptions import ClientError

from setup_iot import (CERT_DIR, CONFIG_PATH, FUNCTION_NAME, POLICY_NAME,
                       ROLE_NAME, RULE_NAME, THINGS)


def quiet(fn, *args, **kwargs):
    """Run an AWS call, ignoring 'not found' so teardown can run twice."""
    try:
        return fn(*args, **kwargs)
    except ClientError as exc:
        if exc.response["Error"]["Code"] in ("ResourceNotFoundException", "NoSuchEntity",
                                              "UnauthorizedException"):
            return None
        raise


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--region", default="ap-south-1")
    p.add_argument("--profile", default=None)
    p.add_argument("--yes", action="store_true", help="really delete")
    args = p.parse_args(argv)
    if not args.yes:
        sys.exit("This deletes PC1's AWS resources. Run again with --yes.")

    session = boto3.Session(profile_name=args.profile, region_name=args.region)
    iot, lam, iam = session.client("iot"), session.client("lambda"), session.client("iam")

    quiet(iot.delete_topic_rule, ruleName=RULE_NAME)
    quiet(lam.delete_function, FunctionName=FUNCTION_NAME)
    print("rule and lambda: deleted")

    for policy in ("ushma-write-readings",):
        quiet(iam.delete_role_policy, RoleName=ROLE_NAME, PolicyName=policy)
    quiet(iam.detach_role_policy, RoleName=ROLE_NAME,
          PolicyArn="arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole")
    quiet(iam.delete_role, RoleName=ROLE_NAME)
    print("role: deleted")

    for thing in THINGS.values():
        principals = quiet(iot.list_thing_principals, thingName=thing) or {}
        for cert_arn in principals.get("principals", []):
            cert_id = cert_arn.rsplit("/", 1)[-1]
            iot.detach_thing_principal(thingName=thing, principal=cert_arn)
            quiet(iot.detach_policy, policyName=POLICY_NAME, target=cert_arn)
            iot.update_certificate(certificateId=cert_id, newStatus="INACTIVE")
            iot.delete_certificate(certificateId=cert_id, forceDelete=True)
        quiet(iot.delete_thing, thingName=thing)
        for suffix in (".cert.pem", ".private.key", ".cert.arn"):
            (CERT_DIR / f"{thing}{suffix}").unlink(missing_ok=True)
        print(f"thing {thing}: deleted")

    quiet(iot.delete_policy, policyName=POLICY_NAME)
    CONFIG_PATH.unlink(missing_ok=True)
    print("policy and config.local.json: deleted (ushma-readings kept)")


if __name__ == "__main__":
    main()
