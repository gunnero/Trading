"""One read-only TWS position snapshot. Account IDs stay in this process."""
import json
import sys
from decimal import Decimal

from ibapi.client import EClient
from ibapi.wrapper import EWrapper


class PositionSnapshot(EWrapper, EClient):
    def __init__(self, contract_ids):
        EClient.__init__(self, self)
        self.requested = set(contract_ids)
        self.received = {}
        self.started = False
        self.complete = False
        self.failed = False

    def nextValidId(self, _):
        if not self.started:
            self.started = True
            self.reqPositions()

    def position(self, account, contract, pos, _avg_cost):
        if contract.conId not in self.requested:
            return
        pos = Decimal(str(pos))
        if not account or not pos.is_finite() or pos != int(pos):
            self.failed = True
            return
        self.received[(account, contract.conId)] = {
            "id": contract.conId, "type": contract.secType, "currency": contract.currency,
            "symbol": contract.symbol.replace(" ", "."), "right": contract.right,
            "expiration": contract.lastTradeDateOrContractMonth, "strike": contract.strike,
            "multiplier": contract.multiplier, "quantity": int(pos),
        }

    def positionEnd(self):
        self.complete = self.started and not self.failed
        self.cancelPositions()
        self.disconnect()

    def error(self, reqId, errorTime, errorCode, errorString, advancedOrderRejectJson=""):
        # Farm connectivity notices unrelated to positions.
        if errorCode not in {2104, 2106, 2107, 2108, 2158}:
            self.failed = True
            self.disconnect()

    def result(self):
        if not self.complete or self.failed:
            return {"complete": False}
        return {"complete": True, "rows": [row for _, row in sorted(self.received.items())]}


if __name__ == "__main__":
    client = PositionSnapshot(json.load(sys.stdin))
    try:
        client.connect("127.0.0.1", int(sys.argv[1]), clientId=int(sys.argv[2]))
        client.run()
    finally:
        client.disconnect()
    print(json.dumps(client.result(), allow_nan=False), flush=True)
