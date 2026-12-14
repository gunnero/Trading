"""Read-only TWS Time & Sales and best bid/ask for one verified U.S. listing."""

import json
import math
import re
import sys
import time
from collections import deque

from ibapi.client import EClient
from ibapi.contract import Contract
from ibapi.wrapper import EWrapper


LISTINGS = {"SPY": {"ARCA"}, "QQQ": {"NASDAQ", "ISLAND"}}
CONNECTION_ERRORS = {502, 504, 326, 1100, 1101, 1300, 2110}
REQUEST_ERRORS = {101, 200, 321, 354, 420, 576, 10089, 10090, 10091, 10167,
                  10168, 10186, 10187, 10189, 10197, 10198, 10199, 10276}
LISTING, TRADES, QUOTE = 1, 2, 3


def emit(event, **values):
    print(json.dumps({"event": event, **values}, allow_nan=False), flush=True)


def number(value, maximum):
    try:
        value = float(value)
    except (TypeError, ValueError, OverflowError):
        return None
    return value if math.isfinite(value) and 0 < value < maximum else None


class OrderFlowClient(EWrapper, EClient):
    def __init__(self, symbol):
        EClient.__init__(self, self)
        self.symbol = symbol
        self.started = False
        self.matches = {}
        self.contract = None
        self.next_quote_request = None
        self.next_flush = 0
        self.next_heartbeat = 0
        self.trades = deque(maxlen=120)
        self.quote = None

    def nextValidId(self, _order_id):
        if self.started:
            return
        self.started = True
        emit("ready")
        contract = Contract()
        contract.symbol = self.symbol.replace(".", " ")
        contract.secType = "STK"
        contract.currency = "USD"
        contract.exchange = "SMART"
        contract.primaryExchange = "NASDAQ" if "NASDAQ" in LISTINGS[self.symbol] else next(iter(LISTINGS[self.symbol]))
        self.reqContractDetails(LISTING, contract)

    def contractDetails(self, req_id, details):
        contract = details.contract
        if (req_id == LISTING and contract.symbol.replace(" ", ".") == self.symbol and contract.secType == "STK"
                and contract.currency == "USD" and contract.conId > 0
                and contract.primaryExchange in LISTINGS[self.symbol]):
            self.matches[contract.conId] = contract

    def contractDetailsEnd(self, req_id):
        if req_id != LISTING:
            return
        if len(self.matches) != 1:
            emit("issue", feed="listing")
            return
        self.contract = next(iter(self.matches.values()))
        self.contract.exchange = "SMART"
        self.reqTickByTickData(TRADES, self.contract, "AllLast", 0, False)
        # IBKR requires at least 15 seconds between tick requests for one instrument.
        self.next_quote_request = time.monotonic() + 16

    def tickByTickAllLast(self, req_id, _type, timestamp, price, size, _attributes, venue, _conditions):
        price, size = number(price, 1_000_000), number(size, 1_000_000_000)
        if req_id == TRADES and price and size:
            self.trades.append([timestamp * 1000, price, size, venue])

    def tickByTickBidAsk(self, req_id, timestamp, bid, ask, bid_size, ask_size, _attributes):
        bid, ask = number(bid, 1_000_000), number(ask, 1_000_000)
        bid_size, ask_size = number(bid_size, 1_000_000_000), number(ask_size, 1_000_000_000)
        if req_id == QUOTE:
            self.quote = [timestamp * 1000, bid, ask, bid_size, ask_size] if bid and ask and bid <= ask and bid_size and ask_size else []

    def maintain(self):
        if not self.started or not self.isConnected():
            return
        now = time.monotonic()
        if self.next_quote_request is not None and now >= self.next_quote_request:
            self.next_quote_request = None
            self.reqTickByTickData(QUOTE, self.contract, "BidAsk", 0, False)
        if now >= self.next_heartbeat:
            self.next_heartbeat = now + 15
            self.reqCurrentTime()
        if now >= self.next_flush and (self.trades or self.quote is not None):
            self.next_flush = now + 0.2
            emit("ticks", trades=list(self.trades), quote=self.quote)
            self.trades.clear()
            self.quote = None

    msgLoopRec = maintain
    msgLoopTmo = maintain

    def currentTime(self, _timestamp):
        emit("heartbeat")

    def error(self, req_id, _error_time, code, _message, advancedOrderRejectJson=""):
        if code in CONNECTION_ERRORS:
            emit("disconnected", code=code)
            self.disconnect()
        elif code in REQUEST_ERRORS and req_id in (LISTING, TRADES, QUOTE):
            if req_id == TRADES:
                self.trades.clear()
            if req_id == QUOTE:
                self.quote = None
            emit("issue", feed={LISTING: "listing", TRADES: "tape", QUOTE: "quote"}[req_id], code=code)


if __name__ == "__main__":
    symbol = sys.argv[3]
    if symbol not in LISTINGS:
        venue = sys.argv[4] if len(sys.argv) == 5 else None
        if venue not in {"NASDAQ", "NYSE", "ARCA", "BATS", "AMEX"} or not re.fullmatch(r"[A-Z][A-Z0-9.]{0,9}", symbol):
            sys.exit(2)
        LISTINGS[symbol] = {"NASDAQ", "ISLAND"} if venue == "NASDAQ" else {venue}
    client = OrderFlowClient(symbol)
    client.connect("127.0.0.1", int(sys.argv[1]), clientId=int(sys.argv[2]))
    try:
        client.run()
    finally:
        client.disconnect()
