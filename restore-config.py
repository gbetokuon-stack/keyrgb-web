#!/usr/bin/env python3
"""Restore the keyboard's config block from the backup made by the probe."""
import fcntl, os, sys

BACKUP = '/tmp/keyrgb-config-backup.bin'
DEV = sys.argv[1] if len(sys.argv) > 1 else '/dev/hidraw5'

def ioc(d, t, n, s): return (d << 30) | (s << 16) | (ord(t) << 8) | n
GF = lambda n: ioc(3, 'H', 0x07, n)
SF = lambda n: ioc(3, 'H', 0x06, n)
RID, TOTAL = 0x06, 520

def xfer(fd, payload):
    d = bytearray(519); d[0:len(payload)] = payload
    fcntl.ioctl(fd, SF(TOTAL), bytearray(bytes([RID]) + bytes(d)))
    out = bytearray(TOTAL); out[0] = RID
    fcntl.ioctl(fd, GF(TOTAL), out)
    return bytes(out)

cfg = open(BACKUP, 'rb').read()
assert len(cfg) == 128
fd = os.open(DEV, os.O_RDWR | os.O_NONBLOCK)
p = bytearray(7 + 128)
p[0] = 0x04; p[1:5] = bytes([0, 0, 1, 0]); p[5] = 128; p[7:] = cfg
r = xfer(fd, p)
print('ghi config:', r[:8].hex(' '))
os.close(fd)
print('đã khôi phục config từ', BACKUP)
print('  [9]=%02x [10]=%02x [59]=%02x' % (cfg[9], cfg[10], cfg[59]))