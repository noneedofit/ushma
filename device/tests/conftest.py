import sys
from pathlib import Path

DEVICE_DIR = Path(__file__).resolve().parent.parent
for sub in ("lambda", "simulator", "infra"):
    sys.path.insert(0, str(DEVICE_DIR / sub))
