import os
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(BACKEND / "src"), str(BACKEND / "scripts")]

# Fake credentials, so a test can never reach a real AWS account.
os.environ.update(
    AWS_ACCESS_KEY_ID="testing",
    AWS_SECRET_ACCESS_KEY="testing",
    AWS_SESSION_TOKEN="testing",
    AWS_DEFAULT_REGION="ap-south-1",
    AWS_REGION="ap-south-1",
    AUDIO_BUCKET="ushma-audio-test",
)
for name in ("AWS_PROFILE", "DEMO_MODE"):
    os.environ.pop(name, None)
