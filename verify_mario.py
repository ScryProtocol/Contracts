#!/usr/bin/env python3
"""Verify the 6 Conjure -> Mario Johansen payments on-chain.

For each tx: fetch tx + receipt, resolve block timestamp, and decode either a
native ETH transfer or an ERC-20 Transfer event. Confirms the recipient is
Mario's wallet and reports the consistent payer.
"""

import json
import urllib.request
from datetime import datetime, timezone

RPC = "https://ethereum-rpc.publicnode.com"
MARIO = "0x7266B06dA09fd0Db07F0250331146181287eA404".lower()

TXS = {
    "month 1": "0x5f2889191df58de1da51fbfe800c221e74d0beb781bfc4677effc2d710f37e96",
    "month 2": "0x68733f344984b044da37bd2c09920d7990331308f210a22918aac4d110af317b",
    "month 3": "0x283ac3406bb2f7ad6e60024df588e257c23b49541612ba0e79f2273b5652dd82",
    "month 4": "0xc2079453c2b4ad59c3de2abc982c1cea89200cb117fce17581b0f9d9b4412417",
    "month 5": "0x001257b1fd864cffde7d6c91eab3f2c06bb5fe08f540b5ac76761dfff1a957a0",
    "month 6": "0x1d028d4062bbed226d6c81dc09f960e0c9d0449c59312e6f0c6debd79ffe8664",
}

TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef"


def rpc(method, params):
    payload = json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode()
    req = urllib.request.Request(RPC, data=payload, headers={
        "Content-Type": "application/json",
        "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) payment-verify/1.0",
    })
    with urllib.request.urlopen(req, timeout=40) as r:
        out = json.load(r)
    if "error" in out:
        raise RuntimeError(out["error"])
    return out["result"]


def block_time(block_hex):
    blk = rpc("eth_getBlockByNumber", [block_hex, False])
    ts = int(blk["timestamp"], 16)
    return datetime.fromtimestamp(ts, tz=timezone.utc)


def call(to, data):
    return rpc("eth_call", [{"to": to, "data": data}, "latest"])


def token_meta(addr):
    # symbol() 0x95d89b41, decimals() 0x313ce567
    try:
        raw = call(addr, "0x95d89b41")
        # dynamic string: skip 64-byte offset + 64-byte len, then bytes
        b = bytes.fromhex(raw[2:])
        length = int.from_bytes(b[32:64], "big")
        symbol = b[64:64 + length].decode("utf-8", "replace").strip("\x00") if length else ""
    except Exception:
        symbol = "?"
    try:
        dec = int(call(addr, "0x313ce567"), 16)
    except Exception:
        dec = 18
    return symbol, dec


def topic_addr(t):
    return "0x" + t[-40:]


def fmt_amount(raw_int, decimals):
    whole = raw_int // (10 ** decimals)
    frac = raw_int % (10 ** decimals)
    if frac == 0:
        return f"{whole:,}"
    s = f"{frac:0{decimals}d}".rstrip("0")
    return f"{whole:,}.{s}"


def main():
    rows = []
    payers = set()
    for label, h in TXS.items():
        tx = rpc("eth_getTransactionByHash", [h])
        rcpt = rpc("eth_getTransactionReceipt", [h])
        dt = block_time(tx["blockNumber"])
        date = dt.strftime("%Y-%m-%d")
        status = "ok" if rcpt.get("status") == "0x1" else "FAILED"
        sender = tx["from"].lower()
        value = int(tx["value"], 16)

        transfers = []
        for log in rcpt.get("logs", []):
            if log["topics"] and log["topics"][0].lower() == TRANSFER_TOPIC and len(log["topics"]) == 3:
                token = log["address"]
                frm = topic_addr(log["topics"][1]).lower()
                to = topic_addr(log["topics"][2]).lower()
                amt = int(log["data"], 16) if log["data"] not in ("0x", "") else 0
                sym, dec = token_meta(token)
                transfers.append((token, frm, to, amt, sym, dec))

        if value > 0 and tx["to"]:
            asset = "ETH"
            amount = fmt_amount(value, 18)
            recipient = tx["to"].lower()
            token_addr = "-"
            to_mario = recipient == MARIO
            frm = sender
        elif transfers:
            # take the transfer whose recipient is Mario, else the first
            chosen = next((t for t in transfers if t[2] == MARIO), transfers[0])
            token_addr, frm, recipient, amt, sym, dec = chosen
            asset = sym
            amount = fmt_amount(amt, dec)
            to_mario = recipient == MARIO
        else:
            asset = "NONE"
            amount = "0"
            recipient = "-"
            token_addr = "-"
            frm = sender
            to_mario = False

        payers.add(frm)
        rows.append({
            "label": label, "date": date, "status": status, "asset": asset,
            "amount": amount, "from": frm, "to": recipient, "to_mario": to_mario,
            "token": token_addr, "tx_sender": sender, "hash": h,
        })

    print(f"{'period':8} {'date':11} {'asset':6} {'amount':>22} {'->Mario':8} {'status':7} payer")
    print("-" * 100)
    for r in rows:
        print(f"{r['label']:8} {r['date']:11} {r['asset']:6} {r['amount']:>22} "
              f"{str(r['to_mario']):8} {r['status']:7} {r['from']}")
    print("\nDistinct payers (from):")
    for p in sorted(payers):
        print(" ", p)
    print("\nToken contracts referenced:")
    for r in rows:
        if r["token"] not in ("-",):
            print(f"  {r['label']}: {r['token']} ({r['asset']})")
    print("\nFull JSON:")
    print(json.dumps(rows, indent=2))


if __name__ == "__main__":
    main()
