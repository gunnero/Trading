"""Read-only TWS history for one validated journal option."""
import json
import math
import sys

from ibapi.client import EClient
from ibapi.contract import Contract
from ibapi.wrapper import EWrapper


class OptionHistory(EWrapper, EClient):
    def __init__(self, query):
        EClient.__init__(self, self)
        self.query = query
        self.started = False
        self.contracts = {}
        self.bars = []
        self.result = {"status": "offline"}

    def finish(self, status, **fields):
        self.result = {"status": status, **fields}
        self.disconnect()

    def nextValidId(self, _order_id):
        if self.started:
            return
        self.started = True
        q = self.query
        contract = Contract()
        contract.secType = "OPT"
        contract.exchange = "SMART"
        contract.currency = "USD"
        if q.get("conId"):
            contract.conId = q["conId"]
        else:
            contract.symbol = q["symbol"].replace(".", " ")
            contract.lastTradeDateOrContractMonth = q["expiration"]
            contract.right = q["right"]
            contract.strike = q["strike"]
            contract.multiplier = str(q["multiplier"])
        self.reqContractDetails(1, contract)

    def contractDetails(self, reqId, details):
        if reqId != 1:
            return
        q, c = self.query, details.contract
        if (c.secType == "OPT" and c.currency == "USD" and c.conId > 0
                and (not q.get("conId") or c.conId == q["conId"])
                and q["symbol"] in {c.symbol.replace(" ", "."), c.tradingClass}
                and c.lastTradeDateOrContractMonth[:8] == q["expiration"]
                and c.right == q["right"] and c.strike == q["strike"]
                and c.multiplier == str(q["multiplier"])):
            self.contracts[c.conId] = c

    def contractDetailsEnd(self, reqId):
        if reqId != 1:
            return
        if len(self.contracts) != 1:
            self.finish("ambiguous" if self.contracts else "contract")
            return
        contract = next(iter(self.contracts.values()))
        contract.exchange = "SMART"
        self.reqHistoricalData(2, contract, self.query["end"], self.query["duration"],
                               "1 min", "TRADES", 0, 2, False, [])

    def historicalData(self, reqId, bar):
        if reqId != 2:
            return
        if len(self.bars) >= 50_000:
            self.finish("limit")
            return
        try:
            date = int(bar.date)
            prices = [float(bar.open), float(bar.close), float(bar.low), float(bar.high)]
            volume = float(bar.volume)
        except (TypeError, ValueError, OverflowError):
            return
        if (date > 0 and all(math.isfinite(p) and 0 < p <= 1_000_000 for p in prices)
                and math.isfinite(volume) and 0 < volume <= 1_000_000_000):
            self.bars.append([date, *prices, volume])

    def historicalDataEnd(self, reqId, _start, _end):
        if reqId == 2:
            self.finish("ok" if self.bars else "empty", bars=self.bars)

    def error(self, reqId, _error_time, code, message, _advanced_order_reject=""):
        if code in {502, 504, 326, 1100, 1300, 2110}:
            self.finish("offline")
        elif reqId in {1, 2}:
            if code == 166:
                self.finish("expired")
            elif code in {354, 10089, 10090, 10167, 10168, 10186} or (code == 162 and "permissions" in message.lower()):
                self.finish("entitlement")
            elif code in {162, 165}:
                self.finish("empty" if "no data" in message.lower() else "unavailable")
            elif code in {200, 321, 420}:
                self.finish("contract" if reqId == 1 else "unavailable")


if __name__ == "__main__":
    client = OptionHistory(json.loads(sys.argv[3]))
    client.connect("127.0.0.1", int(sys.argv[1]), clientId=int(sys.argv[2]))
    try:
        client.run()
    finally:
        client.disconnect()
    print(json.dumps(client.result, allow_nan=False, separators=(",", ":")), flush=True)
