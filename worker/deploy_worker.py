#!/usr/bin/env python3
"""Deploy tradelens-data Worker via Cloudflare API (custom.cloudflare)."""
import json, os, sys, urllib.request, urllib.error, uuid
sys.path.insert(0, "/opt/muse/skills/custom-connector-setup/bin")
from dynamic_credentials import add_surrogate_to_request, read_json_response

ACCT = "12ea19387f3903be7c763822576b9328"
SCRIPT = "tradelens-data"
SRC = os.path.expanduser("~/workspace/tradelens/worker/worker.js")

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise RuntimeError("redirect refused")

def call(method, path, data=None, ctype="application/json"):
    req = urllib.request.Request(
        f"https://api.cloudflare.com/client/v4{path}", data=data, method=method,
        headers={"Content-Type": ctype})
    add_surrogate_to_request(req, "custom.cloudflare", allowed_hosts=["api.cloudflare.com"])
    try:
        with urllib.request.build_opener(NoRedirect()).open(req, timeout=60) as r:
            return r.status, read_json_response(r)
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode(errors="replace")[:1500]

# 1. account workers.dev subdomain
st, resp = call("GET", f"/accounts/{ACCT}/workers/subdomain")
print("subdomain", st, json.dumps(resp)[:400])
sub = (resp.get("result") or {}).get("subdomain") if isinstance(resp, dict) else None

# 2. upload script (multipart: metadata + module)
boundary = "----tl" + uuid.uuid4().hex
metadata = json.dumps({"main_module": "worker.js", "compatibility_date": "2025-06-01"})
code = open(SRC, "rb").read()
body = b""
body += f"--{boundary}\r\nContent-Disposition: form-data; name=\"metadata\"\r\nContent-Type: application/json\r\n\r\n{metadata}\r\n".encode()
body += f"--{boundary}\r\nContent-Disposition: form-data; name=\"worker.js\"; filename=\"worker.js\"\r\nContent-Type: application/javascript+module\r\n\r\n".encode()
body += code + f"\r\n--{boundary}--\r\n".encode()
st, resp = call("PUT", f"/accounts/{ACCT}/workers/scripts/{SCRIPT}", body,
                f"multipart/form-data; boundary={boundary}")
print("upload", st, json.dumps(resp)[:600] if isinstance(resp, dict) else resp)
if st not in (200, 201):
    sys.exit(1)

# 3. enable workers.dev route for the script
st, resp = call("POST", f"/accounts/{ACCT}/workers/scripts/{SCRIPT}/subdomain",
                json.dumps({"enabled": True}).encode())
print("enable subdomain", st, json.dumps(resp)[:400] if isinstance(resp, dict) else resp)
if sub:
    print("URL", f"https://{SCRIPT}.{sub}.workers.dev/")
