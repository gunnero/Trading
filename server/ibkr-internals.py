"""Read-only market statistics. Fixed IBKR mappings, no snapshots or orders."""
import json
import math
import sys
import time

from ibapi.client import EClient
from ibapi.contract import Contract
from ibapi.wrapper import EWrapper

# IBKR TWS API Market Indicators and Market Statistics FAQ 52490332.
# Do not use bid size for unchanged issues. The two references differ.
SUFFIX = {"NYSE": "NYSE", "NASDAQ": "NASD"}
FEEDS = {1: "AD", 2: "TICK", 3: "TRIN"}


def emit(event, **values):
    print(json.dumps({"event": event, **values}, allow_nan=False), flush=True)


class Internals(EWrapper, EClient):
    def __init__(self, exchange):
        EClient.__init__(self, self)
        self.exchange = exchange
        self.started = False
        self.heartbeat = 0

    def nextValidId(self, _):
        if self.started:
            return
        self.started = True
        emit("ready")
        self.reqMarketDataType(1)
        for request, name in FEEDS.items():
            contract = Contract()
            contract.symbol = name + "-" + SUFFIX[self.exchange]
            contract.secType = "IND"
            contract.currency = "USD"
            contract.exchange = self.exchange
            self.reqMktData(request, contract, "", False, False, [])

    def marketDataType(self, reqId, marketDataType):
        if reqId in FEEDS:
            emit("mode", request=reqId, mode=marketDataType)

    def tickPrice(self, reqId, tickType, price, attrib):
        if (reqId, tickType) in ((1, 1), (1, 2), (2, 4), (3, 4)):
            emit("price", request=reqId, tick=tickType,
                 value=price if math.isfinite(price) else None, received=int(time.time()*1000))

    def maintain(self):
        if self.started and self.isConnected() and time.monotonic() >= self.heartbeat:
            self.heartbeat = time.monotonic()+15
            self.reqCurrentTime()

    msgLoopRec = maintain
    msgLoopTmo = maintain

    def currentTime(self, _):
        emit("heartbeat")

    def error(self, reqId, errorTime, errorCode, errorString, advancedOrderRejectJson=""):
        if errorCode in (2104, 2106, 2107, 2108, 2158):
            return
        if reqId in FEEDS:
            emit("issue", request=reqId, code=errorCode)
        else:
            emit("disconnected")
            self.disconnect()


if __name__ == "__main__":
    exchange = sys.argv[3]
    if exchange not in SUFFIX:
        sys.exit(2)
    client = Internals(exchange)
    try:
        client.connect("127.0.0.1", int(sys.argv[1]), clientId=int(sys.argv[2]))
        client.run()
    finally:
        client.disconnect()
