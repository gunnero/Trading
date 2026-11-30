"""Read-only TWS API client for the saved DESK market-data basket."""

import json
import re
import sys
import time

from ibapi.client import EClient
from ibapi.contract import Contract
from ibapi.wrapper import EWrapper


REQUEST_ERRORS = {162, 165, 166, 200, 321, 354, 420, 10167, 10168, 10186,
                  10187, 10197, 10276, 10089, 10090, 10091, 101, 2117, 2186, 2187, 2188}
QUOTE_ID = 1000
HISTORY_ID = 2000


def emit(event, **data):
    print(json.dumps({"event": event, **data}, allow_nan=False), flush=True)


class MarketClient(EWrapper, EClient):
    def __init__(self, listings, day):
        EClient.__init__(self, self)
        self.listings = dict(enumerate(listings, 1))
        self.day = day
        self.contracts = {key: {} for key in self.listings}
        self.pending_history = {}
        self.started = False
        self.next_send = 0

    def paced(self, request, *args):
        wait = self.next_send - time.monotonic()
        if wait > 0:
            time.sleep(wait)
        self.next_send = time.monotonic() + 0.04
        request(*args)

    def nextValidId(self, orderId):
        if self.started:
            return
        self.started = True
        emit("ready")
        self.reqMarketDataType(1)
        for req_id, listing in self.listings.items():
            contract = Contract()
            contract.symbol = listing["symbol"].replace(".", " ")
            contract.secType = listing["type"]
            contract.currency = "USD"
            if contract.secType == "STK":
                contract.exchange = "SMART"
                contract.primaryExchange = listing["venue"]
            else:
                contract.exchange = listing["venue"]
                contract.tradingClass = listing["symbol"]
            self.paced(self.reqContractDetails, req_id, contract)

    def contractDetails(self, reqId, contractDetails):
        listing = self.listings.get(reqId)
        if not listing:
            return
        contract = contractDetails.contract
        if (contract.symbol.replace(" ", ".") != listing["symbol"] or contract.secType != listing["type"]
                or contract.currency != "USD" or contract.conId <= 0):
            return
        venue = listing["venue"]
        if contract.secType == "STK":
            venues = {venue, "ISLAND"} if venue == "NASDAQ" else {venue}
            if contract.primaryExchange in venues:
                self.contracts[reqId][contract.conId] = (contract, "")
        else:
            expiry = contract.lastTradeDateOrContractMonth.split(" ")[0]
            venues = {venue, "GLOBEX"} if venue == "CME" else {venue}
            if (contract.exchange in venues and contract.tradingClass == listing["symbol"]
                    and re.fullmatch(r"\d{8}", expiry) and expiry > self.day
                    and re.fullmatch(r"[A-Z0-9]{2,16}", contract.localSymbol)):
                self.contracts[reqId][contract.conId] = (contract, expiry)

    def contractDetailsEnd(self, reqId):
        listing = self.listings.get(reqId)
        if not listing:
            return
        symbol = listing["key"]
        contracts = self.contracts[reqId]
        is_stock = listing["type"] == "STK"
        if not contracts or (is_stock and len(contracts) != 1):
            emit("issue", symbol=symbol, channel="listing")
            return
        ordered = sorted(contracts.values(), key=lambda item: item[1])
        contract, expiry = ordered[0]
        if not is_stock and len(ordered) > 1 and ordered[1][1] == expiry:
            emit("issue", symbol=symbol, channel="listing")
            return
        if is_stock:
            contract.exchange = "SMART"
            emit("listing", symbol=symbol, conId=contract.conId)
        else:
            emit("listing", symbol=symbol, conId=contract.conId, contract=contract.localSymbol, expires=expiry)
        self.paced(self.reqMktData, reqId + QUOTE_ID, contract, "375" if is_stock else "233", False, False, [])
        if symbol in {"SPY", "QQQ"}:
            self.pending_history[reqId + HISTORY_ID] = []
            self.paced(self.reqHistoricalData, reqId + HISTORY_ID, contract, "", "3 D", "2 mins", "TRADES", 1, 2, True, [])

    def marketDataType(self, reqId, marketDataType):
        listing = self.listings.get(reqId - QUOTE_ID)
        if listing:
            emit("mode", symbol=listing["key"], mode=marketDataType)

    def tickPrice(self, reqId, tickType, price, attrib):
        listing = self.listings.get(reqId - QUOTE_ID)
        if listing and tickType == 9 and 0 < price < 1_000_000:
            emit("close", symbol=listing["key"], price=price)

    def tickString(self, reqId, tickType, value):
        listing = self.listings.get(reqId - QUOTE_ID)
        if not listing or tickType != (77 if listing["type"] == "STK" else 48):
            return
        try:
            price, size, traded_at, *_ = value.split(";")
            price, size, traded_at = float(price), float(size), int(traded_at)
        except ValueError:
            return
        # RT Trade Volume provides a price and exchange trade timestamp together.
        if 0 < price < 1_000_000 and 0 < size < 1_000_000_000 and traded_at > 0:
            emit("trade", symbol=listing["key"], price=price, at=traded_at)

    @staticmethod
    def bar_values(bar):
        try:
            timestamp = int(bar.date)
            values = [float(value) for value in (bar.open, bar.close, bar.low, bar.high)]
            volume = float(bar.volume)
        except (TypeError, ValueError, OverflowError):
            return None
        if not all(0 < value < 1_000_000 for value in values):
            return None
        return [timestamp, *values, volume if 0 <= volume < 1_000_000_000_000 else None]

    def historicalData(self, reqId, bar):
        if reqId in self.pending_history:
            rows = self.pending_history[reqId]
            row = self.bar_values(bar)
            if row and len(rows) < 1500:
                rows.append(row)

    def historicalDataEnd(self, reqId, start, end):
        if reqId in self.pending_history:
            emit("history", symbol=self.listings[reqId - HISTORY_ID]["key"], rows=self.pending_history.pop(reqId))

    def historicalDataUpdate(self, reqId, bar):
        listing = self.listings.get(reqId - HISTORY_ID)
        if listing and listing["key"] in {"SPY", "QQQ"} and reqId not in self.pending_history:
            row = self.bar_values(bar)
            if row:
                emit("bar", symbol=listing["key"], row=row)

    def error(self, reqId, errorTime, errorCode, errorMsg, advancedOrderRejectJson=""):
        # The modern SDK includes errorTime. Only fixed status codes cross the bridge.
        if errorCode in {502, 504, 326, 1100, 1101, 1300, 2110}:
            emit("disconnected", code=errorCode)
            self.disconnect()
        elif errorCode in REQUEST_ERRORS:
            for base, channel in [(0, "listing"), (QUOTE_ID, "quote"), (HISTORY_ID, "history")]:
                listing = self.listings.get(reqId - base)
                if listing:
                    emit("issue", symbol=listing["key"], channel=channel, code=errorCode)
                    break


if __name__ == "__main__":
    client = MarketClient(json.loads(sys.argv[3]), sys.argv[4])
    client.connect("127.0.0.1", int(sys.argv[1]), clientId=int(sys.argv[2]))
    try:
        client.run()
    finally:
        client.disconnect()
