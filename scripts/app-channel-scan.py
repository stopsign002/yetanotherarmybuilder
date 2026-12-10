#!/usr/bin/env python3
"""app-channel-scan.py - does GW's app fetch rules data at runtime? (DATASET.md section 11, issue #141)

  python3 -I scripts/app-channel-scan.py <package.xapk>

Static only: the .xapk and its base APK are opened in memory, nothing is run or
unpacked. Prints (1) every URL / host string in the base APK's dex files and
resources.arsc, minus well-known library noise, (2) the app's own network DTO
packages, (3) the assets the package seeds from. If a new release grows a data
host (a CDN, a /data or /dump path) or a network DTO that is not battle/roster/
entitlement, the "app release = data version" assumption needs re-checking.

Get a package with the pinned apkeep, into an empty temp dir, and delete it after:
  apkeep -a com.gamesworkshop.w40k@X.Y.Z -d apk-pure -o acknowledge_dangers=true <tmpdir>
"""
import io
import re
import struct
import sys
import zipfile

NOISE = re.compile(r"android\.com|googlesource|w3\.org|apache\.org|github\.com|kotl\.in|ktor\.io|jetbrains|"
                   r"slf4j|example\.com|localhost|goo\.gle?|mozilla\.org|publicsuffix|eclipse\.org|placecage|"
                   r"atlassian\.net|app-measurement|googleadservices|googlesyndication|crashlytics|"
                   r"firebaseinstallations|schemas|adobe\.com")
URL = re.compile(rb"https?://[A-Za-z0-9._\-]+(?:/[A-Za-z0-9._~%/\-{}:$]*)?")


def uleb(b, o):
    r = s = 0
    while True:
        x = b[o]
        o += 1
        r |= (x & 0x7F) << s
        s += 7
        if x < 0x80:
            return r, o


def dex_strings(b):
    cnt, off = struct.unpack_from("<II", b, 0x38)
    for i in range(cnt):
        so, = struct.unpack_from("<I", b, off + 4 * i)
        _, o = uleb(b, so)
        yield b[o:b.index(b"\0", o)].decode("utf-8", "replace")


def main(path):
    outer = zipfile.ZipFile(path)
    base_name = next(n for n in outer.namelist() if n.endswith(".apk") and not n.startswith("config."))
    base = zipfile.ZipFile(io.BytesIO(outer.read(base_name)))
    urls, dtos = set(), set()
    for n in base.namelist():
        if re.match(r"classes\d*\.dex$", n):
            for s in dex_strings(base.read(n)):
                urls.update(m.decode() for m in URL.findall(s.encode()))
                m = re.search(r"com[./]gamesworkshop[./]w40k[./]network[./]([A-Za-z./]+?)[./][A-Z]", s)
                if m:
                    dtos.add(m.group(1).replace("/", "."))
        elif n == "resources.arsc":
            urls.update(m.decode() for m in URL.findall(base.read(n)))
    print("== URLs (library noise dropped)")
    for u in sorted(u for u in urls if not NOISE.search(u)):
        print("  " + u)
    print("== app network packages")
    for d in sorted(dtos):
        print("  " + d)
    print("== assets/")
    for n in base.namelist():
        if n.startswith("assets/"):
            print("  " + n)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
