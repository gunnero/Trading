"""One read-only TWS option window. stdin changes the view, stdout carries snapshots."""
import datetime
from collections import deque
import json
import logging
import math
import queue
import sys
import threading
import time

from ibapi.client import EClient
from ibapi.contract import Contract
from ibapi.wrapper import EWrapper

logging.disable(logging.CRITICAL)
VENUES = {'SPY': ['ARCA'], 'QQQ': ['NASDAQ', 'ISLAND']}
FATAL = {326, 502, 504, 1100, 1101, 1300, 2110}
ISSUES = {101, 200, 321, 354, 420, 10089, 10090, 10091, 10167, 10168, 10186, 10197}


def emit(**data):
    print(json.dumps(data, allow_nan=False, separators=(',', ':')), flush=True)


def stamp():
    return int(time.time()*1000)


def valid(value, low=0, high=1e7):
    return value is not None and math.isfinite(value) and low <= value < high


def contract(symbol, kind):
    c = Contract()
    c.symbol, c.currency, c.exchange, c.secType = symbol.replace('.', ' '), 'USD', 'SMART', kind
    return c


class TradeSample:
    """One verified standard option. Only aggregates leave this window."""
    def __init__(self):
        self.since = stamp()
        self.quotes = deque(maxlen=128)
        self.prints = deque(maxlen=1024)
        self.total = 0
        self.latest = 0
        self.clipped = 0

    def quote(self, row):
        self.quotes.append((row.get('bid'), row.get('ask'), row.get('bidAt', 0), row.get('askAt', 0)))

    def receive(self, value, now):
        # RTTradeVolume (77) is sampled. Never combine it with RTVolume (48)
        # or construct prints from separately arriving last price and size.
        if not isinstance(value, str) or len(value) > 256:
            return
        try:
            price, size, at, total, _, single = value.split(';')
            price, size, at, total = float(price), float(size), int(at), float(total)
        except (ValueError, OverflowError):
            return
        if (single != 'true' or not valid(price, .000001, 100000)
                or not valid(size, 1, 1000000) or not size.is_integer()
                or not valid(total, size, 1e11) or not total.is_integer()
                or not max(self.since, now-5000, self.latest) <= at <= now
                or total < self.total + size):
            return
        self.total, self.latest = total, at
        side = 'unknown'
        for bid, ask, bt, qt in reversed(self.quotes):
            if max(bt, qt) >= at:
                continue
            if bid and ask and bid < ask and min(bt, qt) >= at-2000 and bid <= price <= ask:
                if price == ask:
                    side = 'ask'
                elif price == bid:
                    side = 'bid'
            break
        if len(self.prints) == self.prints.maxlen:
            self.clipped = self.prints[0][0]
        # pick() rejects all multipliers except 100. Store integer cents.
        self.prints.append((at, side, int(size), round(price * size * 10000)))

    def summary(self, now):
        while self.prints and self.prints[0][0] <= now-60000:
            self.prints.popleft()
        result = dict(start=max(self.since, now-60000), prints=len(self.prints),
                      last=self.prints[-1][0] if self.prints else None,
                      clipped=self.clipped > now-60000, ask=[0,0], bid=[0,0], unknown=[0,0])
        for _, side, size, cents in self.prints:
            result[side][0] += size
            result[side][1] += cents
        return result


class Window(EWrapper, EClient):
    def __init__(self):
        EClient.__init__(self, self)
        self.ready = threading.Event()
        self.commands = queue.Queue()
        self.cache = {}
        self.listings = {}
        self.ids = 0
        self.lookup = {}
        self.params = {}
        self.details = {}
        self.ticks = {}
        self.samples = {}
        self.errors = {}
        self.lock = threading.RLock()

    def nextValidId(self, orderId):
        self.ready.set()

    def request(self):
        self.ids += 1
        return self.ids

    def error(self, reqId, errorTime, errorCode, errorString, advancedOrderRejectJson=''):
        if errorCode in FATAL:
            emit(fatal=errorCode)
            self.disconnect()
        elif errorCode in ISSUES:
            with self.lock:
                self.errors[reqId] = errorCode
                if reqId in self.ticks:
                    self.ticks[reqId]['issue'] = errorCode
                event = self.lookup.get(reqId)
                if event:
                    event.set()

    def contractDetails(self, reqId, details):
        if reqId in self.lookup and len(self.details.get(reqId, ())) <= 2000:
            self.details.setdefault(reqId, []).append(details.contract)

    def contractDetailsEnd(self, reqId):
        event = self.lookup.get(reqId)
        if event:
            event.set()

    def securityDefinitionOptionParameter(self, reqId, exchange, underlyingConId,
                                          tradingClass, multiplier, expirations, strikes):
        if exchange == 'SMART' and multiplier == '100' and reqId in self.lookup:
            self.params[reqId, underlyingConId, tradingClass] = (
                sorted(d for d in expirations if len(d) == 8 and d.isdigit()),
                sorted(s for s in strikes if valid(s, .01, 1e5)))

    securityDefinitionOptionParameterEnd = contractDetailsEnd

    def marketDataType(self, reqId, marketDataType):
        with self.lock:
            row = self.ticks.get(reqId)
            if row is not None:
                if row.get('mode') and row['mode'] != marketDataType:
                    row.clear()
                    if reqId in self.samples:
                        self.samples[reqId] = TradeSample()
                row['mode'] = marketDataType

    def tickGeneric(self, reqId, tickType, value):
        with self.lock:
            if tickType == 24 and reqId in self.ticks and valid(value, .000001, 10):
                self.ticks[reqId].update(iv30=value, iv30At=stamp())

    def tickPrice(self, reqId, tickType, price, attrib):
        field = {1:'bid', 2:'ask', 4:'last', 9:'close'}.get(tickType)
        with self.lock:
            row = self.ticks.get(reqId)
            if field and row is not None:
                row[field] = price if valid(price, .000001) else None
                row[field+'At'] = stamp()
                if field in ('ask', 'bid') and reqId in self.samples and row.get('mode') == 1:
                    self.samples[reqId].quote(row)

    def tickString(self, reqId, tickType, value):
        with self.lock:
            if tickType == 77 and reqId in self.samples and self.ticks[reqId].get('mode') == 1:
                self.samples[reqId].receive(value, stamp())
            if reqId in self.ticks and tickType == 45 and value.isdigit():
                self.ticks[reqId]['tradeTime'] = int(value)*1000

    def tickSize(self, reqId, tickType, size):
        field = {0:'bidSize', 3:'askSize', 8:'volume', 27:'callOI', 28:'putOI',
                 29:'callVolume', 30:'putVolume'}.get(tickType)
        with self.lock:
            if field and reqId in self.ticks and valid(float(size), 0, 1e11):
                self.ticks[reqId][field] = float(size)
                self.ticks[reqId][field+'At'] = stamp()

    def tickOptionComputation(self, reqId, tickType, attr, iv, delta, price,
                              dividend, gamma, vega, theta, underlying):
        if tickType != 13:
            return
        with self.lock:
            if reqId not in self.ticks:
                return
            model = {'at':stamp()}
            for name, value, low, high in [('iv',iv,.000001,100), ('delta',delta,-1,1.00001),
                    ('gamma',gamma,0,1e4), ('vega',vega,0,1e4), ('theta',theta,-1e4,1e4),
                    ('underlying',underlying,.01,1e5)]:
                if valid(value, low, high) and value != -2:
                    model[name] = value
            self.ticks[reqId]['model'] = model

    def subscribe(self, c, aggregate=False):
        i = self.request()
        self.ticks[i] = {}
        generic = '101' if c.secType == 'OPT' else '' if c.symbol in VENUES else '106'
        if aggregate and c.secType == 'OPT' and c.multiplier == '100':
            self.samples[i] = TradeSample()
            generic = '101,375'
        if aggregate and c.secType == 'STK':
            # Underlying totals are independent of the displayed expiry.
            generic = '100,101' + (','+generic if generic else '')
        self.reqMktData(i, c, generic, False, False, [])
        return i

    def resolve(self, c):
        i = self.request()
        self.lookup[i] = threading.Event()
        self.reqContractDetails(i, c)
        return i

    def pick(self, i, symbol, venues, key=None):
        choices = {}
        for c in self.details.get(i, []):
            if c.symbol.replace(' ', '.') != symbol or c.currency != 'USD' or c.conId <= 0:
                continue
            if key is None:
                if c.secType != 'STK' or c.primaryExchange not in venues:
                    continue
            elif (c.secType != 'OPT' or c.tradingClass != symbol or c.multiplier != '100'
                  or (c.lastTradeDateOrContractMonth[:8], c.strike, c.right) != key):
                continue
            c.exchange = 'SMART'
            choices[c.conId] = c
        return next(iter(choices.values())) if len(choices) == 1 else None

    def stop_ticks(self, ids):
        for i in ids:
            with self.lock:
                self.samples.pop(i, None)
                self.ticks.pop(i, None)
            self.cancelMktData(i)
            time.sleep(.035)

    def wait(self, seconds, condition=lambda:False):
        until = time.monotonic()+seconds
        while time.monotonic()<until and not condition():
            if not self.isConnected() or not self.commands.empty():
                return False
            time.sleep(.08)
        return self.commands.empty() and self.isConnected()

    def comparisons(self, symbol, expiry, today, dates, options, spot):
        # Only after all primary lines have been requested. Never place these
        # extra contracts in the selectable/actionable window or its archive.
        pending = {}
        peer = {'SPY': 'QQQ', 'QQQ': 'SPY'}.get(symbol)
        if peer:
            c = contract(peer, 'STK')
            c.primaryExchange = VENUES[peer][0]
            pending['peer'] = (self.resolve(c), peer, None)
        other = (dates[1] if expiry == today and len(dates) > 1 else
                 today if expiry > today and today in dates else None)
        strikes = {c.strike for c in options if c.right == 'C'} & {c.strike for c in options if c.right == 'P'}
        if other and strikes and spot and not spot.get('issue') and spot.get('last'):
            strike = min(strikes, key=lambda k:(abs(k-spot['last']), k))
            for side in 'CP':
                if not self.wait(.06):
                    break
                c = contract(symbol, 'OPT')
                c.tradingClass, c.lastTradeDateOrContractMonth = symbol, other
                c.strike, c.right, c.multiplier = strike, side, '100'
                pending[side] = (self.resolve(c), symbol, (other, strike, side))
        return pending

    def comparison_lines(self, pending, lines):
        for name, (i, symbol, key) in list(pending.items()):
            if not self.lookup[i].is_set():
                continue
            del pending[name]
            c = self.pick(i, symbol, VENUES.get(symbol, []), key)
            if c and self.commands.empty():
                lines[name] = (self.subscribe(c, name == 'peer'), symbol, key)
                if not self.wait(.06):
                    break

    def comparison_snapshot(self, lines):
        result = {}
        for name, (i, symbol, key) in lines.items():
            tick = self.ticks[i]
            if tick.get('mode') != 1 or tick.get('issue'):
                continue
            if key is None:
                result[name] = dict(tick, symbol=symbol)
            else:
                expiry, strike, side = key
                oi = 'callOI' if side == 'C' else 'putOI'
                result[name] = dict(symbol=symbol, expiry=expiry, right=side, strike=strike,
                                    volume=tick.get('volume'), volumeAt=tick.get('volumeAt'),
                                    oi=tick.get(oi), oiAt=tick.get(oi+'At'), mode=1)
        return result

    def window(self, view):
        symbol, generation = view['symbol'], view['generation']
        mode = view['mode']
        self.reqMarketDataType(1)
        venue = view.get('venue')
        venues = VENUES.get(symbol) or (['NASDAQ', 'ISLAND'] if venue == 'NASDAQ' else [venue])
        if venues[0] not in ('ARCA', 'NASDAQ', 'NYSE', 'AMEX', 'BATS'):
            emit(generation=generation, error='listing')
            return
        listing_key = (symbol, venues[0])
        listing = self.listings.get(listing_key)
        if listing and time.monotonic() < listing[0]:
            _, stock, dates, strikes = listing
            params_id = None
        else:
            stk = contract(symbol, 'STK')
            stk.primaryExchange = venues[0]
            stock_id = self.resolve(stk)
            if not self.wait(10, self.lookup[stock_id].is_set):
                return
            stock = self.pick(stock_id, symbol, venues) if self.lookup[stock_id].is_set() else None
            if not stock:
                emit(generation=generation, error='listing', code=self.errors.get(stock_id))
                return
            params_id = self.request()
            self.lookup[params_id] = threading.Event()
            self.reqSecDefOptParams(params_id, symbol, '', 'STK', stock.conId)
        if mode == 2:
            self.reqMarketDataType(2)
        aggregate = mode == 1 and view.get('aggregate') is True
        spot_id = self.subscribe(stock, aggregate)
        spot = self.ticks[spot_id]
        if not self.wait(12, lambda:(aggregate and spot.get('issue')) or
                         ((params_id is None or self.lookup[params_id].is_set()) and spot.get('last'))):
            return
        # An optional field entitlement must not take the basic chain down.
        if aggregate and (spot.get('issue') or not spot.get('last')):
            self.stop_ticks([spot_id])
            spot_id = self.subscribe(stock)
            spot = self.ticks[spot_id]
            if not self.wait(12, lambda:(params_id is None or self.lookup[params_id].is_set()) and spot.get('last')):
                return
        if params_id is not None:
            dates, strikes = self.params.get((params_id, stock.conId, symbol), ([], []))
            if dates and strikes and self.lookup[params_id].is_set():
                if len(self.listings) >= 64:
                    self.listings.pop(next(iter(self.listings)))
                self.listings[listing_key] = (time.monotonic()+300, stock, dates, strikes)
        dates = [d for d in dates if d >= view['first']]
        if not dates or not strikes:
            emit(generation=generation, error='definitions', code=self.errors.get(params_id))
            return
        expiry = view['expiry'] or dates[0]
        center = view['center'] or spot.get('last') or spot.get('close')
        meta = dict(generation=generation, dates=dates, expiry=expiry, strikes=strikes)
        if expiry not in dates or not center:
            emit(**meta, error='expiry' if expiry not in dates else 'spot', code=spot.get('issue'))
            return
        # Definition strikes span all expirations. Match each exact leg in
        # this narrow window without downloading every contract in the chain.
        index = min(range(len(strikes)), key=lambda i:abs(strikes[i]-center))
        start = max(0, min(len(strikes)-9, index-4))
        window = strikes[start:start+9]
        emit(**meta, window=window, stock=spot.copy(), loading=True)
        requests, options = {}, []
        for strike in sorted(window, key=lambda s:abs(s-center)):
            for right in 'CP':
                key = (expiry, strike, right)
                cached = self.cache.get((stock.conId, key))
                if cached:
                    options.append(cached)
                    continue
                c = contract(symbol, 'OPT')
                c.strike, c.right, c.multiplier = strike, right, '100'
                c.tradingClass, c.lastTradeDateOrContractMonth = symbol, expiry
                requests[self.resolve(c)] = key
                if not self.wait(.06):
                    return
        if not self.wait(20, lambda:all(self.lookup[i].is_set() for i in requests)):
            return
        for i,key in requests.items():
            if not self.lookup[i].is_set():
                continue
            c = self.pick(i, symbol, venues, key)
            if c:
                options.append(c)
                if len(self.cache)>=180:
                    self.cache.pop(next(iter(self.cache)))
                self.cache[stock.conId, key] = c
        if not options:
            emit(**meta, window=window, error='contracts')
            return
        quotes = {}
        interest = {}
        def stream():
            for c in options:
                quotes[self.subscribe(c, aggregate)] = c
                if not self.wait(.05):
                    return False
            return True

        # Open interest is available on standard subscriptions, even when
        # weekend quotes require a separate frozen request.
        self.reqMarketDataType(1)
        if not stream():
            return
        if mode == 2:
            if not self.wait(4, lambda:all(('callOI' if c.right=='C' else 'putOI') in self.ticks[i]
                                           for i,c in quotes.items())):
                return
            for i,c in quotes.items():
                tick = self.ticks[i]
                if tick.get('mode') == 1:
                    field = 'callOI' if c.right=='C' else 'putOI'
                    interest[c.conId] = (tick.get(field), tick.get(field+'At'))
            self.stop_ticks(list(quotes))
            quotes.clear()
            self.reqMarketDataType(2)
            if not stream():
                return
        pending, lines = {}, {}
        if aggregate and not any(self.ticks[i].get('issue') == 101 for i in quotes):
            pending = self.comparisons(symbol, expiry, view['first'], dates, options, spot)
        heartbeat = time.monotonic()
        while self.isConnected() and self.commands.empty():
            if pending:
                self.comparison_lines(pending, lines)
            # Retry denied optional subscriptions once with the Classic fields.
            for i in list(quotes):
                if i in self.samples and self.ticks[i].get('issue'):
                    c = quotes.pop(i)
                    self.stop_ticks([i])
                    quotes[self.subscribe(c)] = c
                    if not self.wait(.05):
                        return
            with self.lock:
                now = stamp()
                rows = []
                for i,c in quotes.items():
                    tick = self.ticks[i]
                    field = 'callOI' if c.right=='C' else 'putOI'
                    oi, received = interest.get(c.conId, (tick.get(field), tick.get(field+'At')))
                    rows.append(dict(tick, strike=c.strike, right=c.right, id=c.conId, oi=oi, oiAt=received))
                    if i in self.samples and tick.get('mode') == 1 and not tick.get('issue'):
                        rows[-1]['tape'] = self.samples[i].summary(now)
                if aggregate:
                    meta['comparisons'] = self.comparison_snapshot(lines)
                emit(**meta, window=window, stock=spot, contracts=rows, at=now)
            if time.monotonic()-heartbeat>15:
                self.reqCurrentTime()
                heartbeat = time.monotonic()
            self.wait(1)

    def alerts(self, view):
        # Only verified conIds passed by the read-only server alert service.
        self.reqMarketDataType(1)
        ids = {}
        for con_id in view['alerts'][:12]:
            c = Contract()
            c.conId, c.exchange = con_id, 'SMART'
            i = self.request()
            ids[i] = con_id
            self.ticks[i] = {}
            self.reqMktData(i, c, '', False, False, [])
            if not self.wait(.06):
                return
        heartbeat = time.monotonic()
        while self.isConnected() and self.commands.empty():
            with self.lock:
                emit(selection=view['selection'], quotes={cid:self.ticks[i] for i,cid in ids.items()})
            if time.monotonic()-heartbeat>15:
                self.reqCurrentTime()
                heartbeat = time.monotonic()
            self.wait(.5)

    def currentTime(self, clock):
        emit(heartbeat=True)

    def inputs(self):
        for line in sys.stdin:
            self.commands.put(json.loads(line))
        self.disconnect()
        self.commands.put(None)

    def serve(self):
        threading.Thread(target=self.run,daemon=True).start()
        if not self.ready.wait(8):
            return
        threading.Thread(target=self.inputs,daemon=True).start()
        emit(heartbeat=True)
        while self.isConnected():
            view = self.commands.get()
            while not self.commands.empty():
                view = self.commands.get()
            if view is None:
                return
            self.lookup.clear()
            self.params.clear()
            self.details.clear()
            self.errors.clear()
            if "alerts" in view:
                self.alerts(view)
            else:
                self.window(view)
            self.stop_ticks(list(self.ticks))


if __name__ == '__main__':
    client = Window()
    try:
        client.connect('127.0.0.1', int(sys.argv[1]), clientId=int(sys.argv[2]))
        if client.isConnected():
            client.serve()
    finally:
        client.disconnect()
