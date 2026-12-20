"""Ushma simulator: publishes fake baby temperature readings.

The defaults are the demo: `--cool B01` takes B01 from 36.6 C to below 35.0 C
in about 27 s, one reading every 3 s, and tools/demo_check.py proves PC2's
DEMO ladder fires coach, asha, referral in turn.

Examples (run from the device/ folder):
  # print readings, no AWS needed
  python simulator/simulate.py --transport stdout --rounds 3

  # the demo: all 15 babies to AWS IoT Core every 3 s, B01 cools
  python simulator/simulate.py --cool B01

  # live data only, nobody cools
  python simulator/simulate.py

  # demo: B03 cools, then skin-to-skin starts and it warms back up
  python simulator/simulate.py --cool B03 --cool-after 3 --warm-after 12

  # 24 h of history for the dashboard chart, then stop
  python simulator/simulate.py --backfill-hours 24 --no-live

Topic: ushma/readings/{babyId}
Payload: {"babyId":"B01","tempC":35.8,"ts":"2026-12-20T21:04:00Z","contact":true,"battery":87}
"""

import argparse
import json
import sys
import time
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
DEVICE_DIR = HERE.parent
REPO_DIR = DEVICE_DIR.parent
sys.path.insert(0, str(HERE))

from model import load_baby_ids, make_babies  # noqa: E402

TOPIC = "ushma/readings/{}"


def iso(dt):
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


# ---------------------------------------------------------------- transports
class StdoutTransport:
    def send(self, reading):
        print(json.dumps(reading), flush=True)

    def flush(self):
        pass

    def close(self):
        pass


class MqttTransport:
    """MQTT over TLS to AWS IoT Core with the X.509 cert from setup_iot.py."""

    def __init__(self, config_path):
        import paho.mqtt.client as mqtt

        cfg = json.loads(Path(config_path).read_text(encoding="utf-8"))
        sim = cfg["simulator"]
        client_id = f"{sim['clientIdPrefix']}-{uuid.uuid4().hex[:6]}"
        self.client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=client_id)
        self.client.tls_set(
            ca_certs=str(DEVICE_DIR / cfg["caFile"]),
            certfile=str(DEVICE_DIR / sim["certFile"]),
            keyfile=str(DEVICE_DIR / sim["keyFile"]),
        )
        self.client.connect(cfg["endpoint"], 8883, keepalive=60)
        self.client.loop_start()
        self.pending = []
        print(f"connected to {cfg['endpoint']} as {client_id}", file=sys.stderr)

    def send(self, reading):
        # Publish the whole round, then wait once in flush(): waiting per
        # message would stretch a 2 s round past 2 s.
        self.pending.append(
            self.client.publish(TOPIC.format(reading["babyId"]), json.dumps(reading), qos=1))

    def flush(self):
        for info in self.pending:
            info.wait_for_publish(timeout=10)
        self.pending = []

    def close(self):
        self.flush()
        self.client.loop_stop()
        self.client.disconnect()


class DynamoTransport:
    """Writes straight to ushma-readings, skipping IoT Core. Uses the same
    validation as the ingest Lambda. Handy for backend work before IoT is up."""

    def __init__(self, region):
        import boto3

        sys.path.insert(0, str(DEVICE_DIR / "lambda"))
        from ingest_readings import TABLE_NAME, to_item

        self.to_item = to_item
        self.table = boto3.resource("dynamodb", region_name=region).Table(TABLE_NAME)

    def send(self, reading):
        self.table.put_item(Item=self.to_item(reading))

    def flush(self):
        pass

    def close(self):
        pass


def make_transport(args):
    if args.transport == "stdout":
        return StdoutTransport()
    if args.transport == "dynamodb":
        return DynamoTransport(args.region)
    if not Path(args.config).is_file():
        sys.exit(f"{args.config} not found. Run infra/setup_iot.py first, or use --transport stdout.")
    return MqttTransport(args.config)


# ---------------------------------------------------------------------- main
def parse_args(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--transport", choices=["mqtt", "dynamodb", "stdout"], default="mqtt")
    p.add_argument("--config", default=str(DEVICE_DIR / "config.local.json"))
    p.add_argument("--region", default="ap-south-1")
    p.add_argument("--seed-file", default=str(REPO_DIR / "docs" / "seed.json"),
                   help="baby list (falls back to B01..B15)")
    p.add_argument("--only", nargs="+", metavar="ID", help="simulate only these babies")
    p.add_argument("--exclude", nargs="+", metavar="ID", default=[],
                   help="skip these babies (e.g. the one the real ESP32 is playing)")
    p.add_argument("--interval", type=float, default=3.0,
                   help="seconds between rounds (3: each alert lands on its own dashboard poll)")
    p.add_argument("--rounds", type=int, default=0, help="live rounds to send, 0 = until Ctrl+C")
    p.add_argument("--step-minutes", type=float, default=0,
                   help="advance the reading clock this many minutes per round "
                        "(fast-forward the night); 0 = real time")
    p.add_argument("--cool", nargs="+", metavar="ID", default=[], help="babies that get cold")
    p.add_argument("--cool-after", type=int, default=1, help="rounds before cooling starts")
    p.add_argument("--cool-rate", type=float, default=0.19, help="C lost per round while cooling")
    p.add_argument("--cool-floor", type=float, default=34.5)
    p.add_argument("--cool-start", type=float, default=36.6,
                   help="the cooling babies' starting temperature")
    p.add_argument("--warm-after", type=int, default=0,
                   help="rounds of cooling before skin-to-skin starts and the baby warms; 0 = never")
    p.add_argument("--detach", nargs="+", metavar="ID", default=[],
                   help="sensors that fall off (read the room, contact:false)")
    p.add_argument("--backfill-hours", type=float, default=0,
                   help="first send this many hours of normal history")
    p.add_argument("--backfill-step-minutes", type=float, default=10)
    p.add_argument("--no-live", action="store_true", help="stop after the backfill")
    p.add_argument("--seed", type=int, default=None, help="random seed for repeatable runs")
    return p.parse_args(argv)


def select_ids(args):
    ids = args.only or load_baby_ids(args.seed_file)
    ids = [i for i in ids if i not in set(args.exclude)]
    unknown = (set(args.cool) | set(args.detach)) - set(ids)
    if unknown:
        sys.exit(f"not in the simulated set: {', '.join(sorted(unknown))}")
    return ids


def backfill(babies, transport, hours, step_minutes, now):
    steps = int(hours * 60 / step_minutes)
    start = now - timedelta(minutes=steps * step_minutes)
    for i in range(steps):
        ts = iso(start + timedelta(minutes=i * step_minutes))
        for baby in babies.values():
            transport.send(baby.reading(ts))
        transport.flush()
    print(f"backfilled {steps} rounds x {len(babies)} babies", file=sys.stderr)


def real_clock():
    return datetime.now(timezone.utc)


def run_live(args, babies, transport, now, clock=real_clock, sleep=time.sleep):
    """Send rounds every args.interval seconds. `clock` and `sleep` are
    swappable so tools/demo_check.py can replay a run without waiting."""
    started = clock()
    cooling_since = None
    last = None
    round_no = 0
    while args.rounds == 0 or round_no < args.rounds:
        if round_no == args.cool_after and args.cool:
            for bid in args.cool:
                babies[bid].mode = "cooling"
            cooling_since = round_no
            print(f"[round {round_no}] cooling {', '.join(args.cool)}", file=sys.stderr)
        if (cooling_since is not None and args.warm_after
                and round_no == cooling_since + args.warm_after):
            for bid in args.cool:
                babies[bid].mode = "warming"
            print(f"[round {round_no}] skin-to-skin: warming {', '.join(args.cool)}", file=sys.stderr)

        if args.step_minutes:
            when = now + timedelta(minutes=round_no * args.step_minutes)
        else:
            when = clock().replace(microsecond=0)
        # ts is the DynamoDB sort key: two rounds in one second would
        # overwrite each other, so always move forward by at least 1 s.
        if last is not None and when <= last:
            when = last + timedelta(seconds=1)
        last = when
        ts = iso(when)
        for baby in babies.values():
            reading = baby.reading(ts)
            transport.send(reading)
            if baby.mode != "normal" or baby.baby_id in args.cool:
                print(f"  {reading['babyId']} {reading['tempC']:.2f}C "
                      f"contact={reading['contact']} ({baby.mode})", file=sys.stderr)
        transport.flush()
        round_no += 1
        if args.rounds == 0 or round_no < args.rounds:
            # Keep a steady rhythm: the time spent sending comes out of the wait.
            due = started + timedelta(seconds=round_no * args.interval)
            sleep(max(0.0, (due - clock()).total_seconds()))
    return round_no


def build_babies(args):
    ids = select_ids(args)
    babies = make_babies(ids, seed=args.seed, cool_rate=args.cool_rate, cool_floor=args.cool_floor)
    for bid in args.detach:
        babies[bid].mode = "detached"
    if args.cool_start is not None:
        for bid in args.cool:
            babies[bid].start_at(args.cool_start)
    return babies


def main(argv=None):
    args = parse_args(argv)
    babies = build_babies(args)
    ids = list(babies)

    if args.rounds == 0 and args.transport != "stdout" and not args.no_live:
        print(
            "WARNING: --rounds 0 runs forever against AWS and writes continuously "
            "to DynamoDB/IoT until Ctrl+C. Pass --rounds N to limit cost.",
            file=sys.stderr,
        )
    transport = make_transport(args)
    now = datetime.now(timezone.utc).replace(microsecond=0)
    try:
        if args.backfill_hours:
            backfill(babies, transport, args.backfill_hours, args.backfill_step_minutes, now)
        if not args.no_live:
            print(f"simulating {len(ids)} babies every {args.interval}s (Ctrl+C to stop)", file=sys.stderr)
            run_live(args, babies, transport, now)
    except KeyboardInterrupt:
        print("stopped", file=sys.stderr)
    finally:
        transport.close()


if __name__ == "__main__":
    main()
