"""Encrypt the app data into one file per login, so the repo can stay public.

Usage:  python3 tools/encrypt_data.py build/ tools/users.json data/u/

users.json lists the logins (keep it OUT of git — see users.example.json):
  [{"username": "admin",  "password": "...", "role": "admin"},
   {"username": "cactus", "password": "...", "role": "customer", "contractor": "Cactus Drilling",
    "displayName": "Cactus Drilling"}]

Optional per login: "appsheet": {"url": "<Apps Script /exec URL>", "key": "<API_KEY>"} for admins, or
{"url": "...", "photoToken": "<token from addCustomerToken()>"} for customers. It is stored only inside that
login's encrypted file. Admins can also enter it on the device under Settings.

- admin     → full field app, every rig and record.
- customer  → read-only portal with ONLY that contractor's rigs and inspections (complete + in progress).

Each login's file is named from a hash of the username and encrypted with a key made from
username + password, so one customer cannot read another customer's file.
"""
import base64, gzip, hashlib, json, os, sys, glob
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC
from cryptography.hazmat.primitives import hashes

ITERATIONS = 310_000

def file_id(username):
    return hashlib.sha256(f'rigcheck:{username.strip().lower()}'.encode()).hexdigest()[:24]

def encrypt(payload, username, password):
    plain = gzip.compress(json.dumps(payload, separators=(',', ':')).encode())
    salt, iv = os.urandom(16), os.urandom(12)
    key = PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=salt, iterations=ITERATIONS) \
        .derive(f'{username.strip().lower()}:{password}'.encode())
    b64 = lambda b: base64.b64encode(b).decode()
    return {'v': 2, 'kdf': 'PBKDF2-SHA256', 'iter': ITERATIONS, 'salt': b64(salt), 'iv': b64(iv),
            'data': b64(AESGCM(key).encrypt(iv, plain, None))}

def payload_for(user, full):
    if user['role'] == 'admin':
        return {**full, 'role': 'admin', 'displayName': user.get('displayName', user['username'])}
    c = user['contractor']
    rigs = [r for r in full['rigs'] if r['contractor'] == c]
    ids = {r['id'] for r in rigs}
    past = [p for p in full['past'] if p['rig']['contractor'] == c and p['status'] in ('Complete', 'In Progress')]
    return {'role': 'customer', 'contractor': c, 'displayName': user.get('displayName', c),
            'checklist': full['checklist'], 'rigs': rigs, 'past': past,
            'history': {k: v for k, v in full['history'].items() if k in ids}, 'damage': full['damage']}

def main(src, users_path, out_dir):
    full = {n: json.load(open(os.path.join(src, f'{n}.json'))) for n in ['checklist', 'rigs', 'history', 'damage', 'past']}
    users = json.load(open(users_path))
    os.makedirs(out_dir, exist_ok=True)
    for old in glob.glob(os.path.join(out_dir, '*.enc')):
        os.remove(old)                      # removed logins stop working
    contractors = {r['contractor'] for r in full['rigs']}
    for u in users:
        if u['role'] == 'customer' and u['contractor'] not in contractors:
            sys.exit(f"Unknown contractor for {u['username']}: {u['contractor']!r}. Known: {sorted(contractors)}")
        p = payload_for(u, full)
        if u.get('appsheet'):
            p['appsheet'] = u['appsheet']   # AppSheet bridge details (script URL + key or photo token), kept inside the encrypted file
        path = os.path.join(out_dir, f"{file_id(u['username'])}.enc")
        json.dump(encrypt(p, u['username'], u['password']), open(path, 'w'))
        print(f"{u['username']:<12} {u['role']:<9} {len(p['rigs']):>3} rigs {len(p['past']):>3} records  → {path}")

if __name__ == '__main__':
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    main(*sys.argv[1:])
