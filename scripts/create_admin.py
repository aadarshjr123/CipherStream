#!/usr/bin/env python3
import argparse
import os
import sys


ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BACKEND = os.path.join(ROOT, "CipherStream")
sys.path.insert(0, BACKEND)

from app.auth import hash_password
from app import db


def main():
    parser = argparse.ArgumentParser(description="Create or update a CipherStream user.")
    parser.add_argument("--username", default="admin")
    parser.add_argument("--password", default="password")
    parser.add_argument("--role", default="admin", choices=["admin", "viewer"])
    args = parser.parse_args()

    db.init_db()
    db.upsert_user(args.username, hash_password(args.password), args.role)
    print(f"User ready: {args.username} ({args.role})")


if __name__ == "__main__":
    main()
