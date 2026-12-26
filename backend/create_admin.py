"""Local account management. Stop dashboard.py before changing accounts."""
import json, os, re, getpass, argparse
from pathlib import Path
from werkzeug.security import generate_password_hash

FILE = Path(__file__).with_name("admins.json")

def users():
    return json.loads(FILE.read_text()) if FILE.is_file() else {}

def save(data):
    temp = FILE.with_suffix(".tmp")
    temp.write_text(json.dumps(data))
    os.chmod(temp, 0o600)
    temp.replace(FILE)

def add(name, password):
    data = users()
    data[name] = generate_password_hash(password, method="scrypt")
    save(data)

def username(s):
    s=s.strip().lower()
    if not re.fullmatch(r"[a-z0-9_.-]{3,32}",s):
        raise SystemExit("Use 3-32 letters, numbers, dots, dashes or underscores.")
    return s

if __name__ == "__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--rename",nargs=2,metavar=("OLD","NEW"))
    args=parser.parse_args()
    if args.rename:
        old,new=map(username,args.rename)
        data=users()
        if old not in data or new in data:
            raise SystemExit("Old username missing or new username already exists. No changes made.")
        if input(f"Rename {old} to {new}? Type RENAME to confirm: ")!="RENAME":
            raise SystemExit("Cancelled.")
        data[new]=data.pop(old)
        save(data)
        print("Username changed. Password unchanged. Restart dashboard.py.")
    else:
        name=username(input("Editor username: "))
        if name in users() and input("Reset this editor's password? Type RESET to confirm: ") != "RESET":
            raise SystemExit("Cancelled")
        password=getpass.getpass("New password (12 to 128 characters): ")
        if not 12<=len(password)<=128 or password!=getpass.getpass("Repeat password: "):
            raise SystemExit("Length or confirmation error. No changes made.")
        add(name,password)
        print("Editor saved. Restart dashboard.py.")
