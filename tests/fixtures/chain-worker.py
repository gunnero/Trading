"""Exercise TWS callbacks without connecting to a broker or requiring its SDK."""
import contextlib
import io
import json
from pathlib import Path
import runpy
import sys
from types import SimpleNamespace

for module, name in [('client', 'EClient'), ('wrapper', 'EWrapper'), ('contract', 'Contract')]:
    sys.modules['ibapi.' + module] = SimpleNamespace(**{name: type(name, (), {'__init__': lambda self, *args: None})})
worker = runpy.run_path(str(Path(__file__).parents[2] / 'server' / 'ibkr-chain.py'))
worker['time'].sleep = lambda _: None


class Fixture(worker['Window']):
    def __init__(self):
        super().__init__()
        self.lookups = 0
        self.active = set()

    def isConnected(self):
        return True

    def reqContractDetails(self, i, c):
        self.lookups += 1
        c.conId = i
        if c.secType == 'OPT':
            if c.strike == 699 and not getattr(self,'future',False):
                c.multiplier = '10'
            if c.strike == 700 and c.right == 'P' and not getattr(self,'future',False):
                self.error(i, 0, 200, 'no match')
                return
        self.contractDetails(i, SimpleNamespace(contract=c))
        self.contractDetailsEnd(i)

    def reqMarketDataType(self, mode):
        self.mode = mode

    def reqSecDefOptParams(self, i, symbol, exchange, kind, underlying):
        self.securityDefinitionOptionParameter(i, 'SMART', underlying, symbol, '100',
            ['20261211', '20261214'] + (['20261215'] if getattr(self, 'future', False) else []), list(range(680, 720)))
        self.securityDefinitionOptionParameterEnd(i)

    def reqMktData(self, i, c, generic, snapshot, regulatory, options):
        self.active.add(i)
        assert len(self.active) <= (22 if getattr(self, "future", False) else 19)
        self.marketDataType(i, self.mode)
        if c.secType == 'STK':
            if generic == '100,101':
                if getattr(self, 'denied', False):
                    self.error(i, 0, 10090, 'missing optional fields')
                    return
                self.tickSize(i, 29, 500)
                self.tickSize(i, 30, 700)
                self.tickSize(i, 27, 123)
                self.tickSize(i, 28, 456)
            else:
                assert generic == ('106' if c.symbol == 'NVDA' else '')
            if generic == '106':
                self.tickGeneric(i, 24, .34)
            self.tickPrice(i, 4, 701.08, None)
            return
        assert c.multiplier == '100'
        if generic == '101,375':
            assert self.mode == 1 and c.symbol == 'QQQ'
            if self.denied:
                self.error(i, 0, 10090, 'unavailable trade reports')
                return
            self.tickString(i, 77, f'1.13;3.0000;{worker["stamp"]()};181.0000;1.17;true')
        else:
            assert generic == '101'
        if self.mode == 1:
            self.tickSize(i, 8, 1111)
            self.tickSize(i, 27, 23)
            self.tickSize(i, 28, 45)
        if self.mode == 2 or not self.frozen:
            self.tickPrice(i, 1, 1.12, None)
            self.tickPrice(i, 2, 1.15, None)
            self.tickSize(i, 0, 50)
            self.tickSize(i, 3, 40)
            self.tickOptionComputation(i, 13, 0, .23, .53, 0, 0, .12, .01, -.39, 701.12)

    def cancelMktData(self, i):
        self.active.remove(i)

    def wait(self, seconds, condition=None):
        if condition:
            assert condition()
        if seconds == 1:
            self.commands.put('end')
        return True


client = Fixture()
for generation, mode in enumerate([2, 1]):
    client.frozen = mode == 2
    with contextlib.redirect_stdout(io.StringIO()) as captured:
        client.window(dict(symbol='SPY', generation=generation, mode=mode,
                           expiry='', center=0, first='20261212'))
    client.commands.get_nowait()
    snapshot = json.loads(captured.getvalue().splitlines()[-1])
    assert 'comparisons' not in snapshot
    assert snapshot['dates'] == ['20261214'] and snapshot['window'][4] == 701
    assert len(snapshot['contracts']) == 15
    assert client.lookups == 19 + generation * 3  # Retry only the missing legs.
    for row in snapshot['contracts']:
        assert 'tape' not in row
        assert row['strike'] != 699 and (row['strike'], row['right']) != (700, 'P')
        assert row['oi'] == (23 if row['right'] == 'C' else 45)
        assert row['mode'] == mode and row['oiAt'] and row['model']['theta'] == -.39
        assert row['askSizeAt'] and row['bidAt'] and row['bid'] == 1.12
    client.stop_ticks(list(client.ticks))
    assert not client.active

with contextlib.redirect_stdout(io.StringIO()) as captured:
    client.window(dict(symbol='NVDA', venue='NASDAQ', generation=3, mode=1,
                       expiry='', center=0, first='20261212'))
snapshot = json.loads(captured.getvalue().splitlines()[-1])
assert snapshot['stock']['iv30'] == .34 and snapshot['stock']['iv30At']
assert client.listings['NVDA', 'NASDAQ'][1].primaryExchange == 'NASDAQ'
assert len(snapshot['contracts']) == 15
client.stop_ticks(list(client.ticks))

for denied in (False, True):
    client = Fixture()
    client.frozen = False
    client.denied = denied
    with contextlib.redirect_stdout(io.StringIO()) as captured:
        client.window(dict(symbol='QQQ', generation=4, mode=1, aggregate=True,
                           expiry='', center=0, first='20261212'))
    snapshot = json.loads(captured.getvalue().splitlines()[-1])
    for row in snapshot['contracts']:
        if denied:
            assert 'tape' not in row and not row.get('issue') and row['bid'] == 1.12
        else:
            assert row['tape']['unknown'] == [3, 33900]
    stock = snapshot['stock']
    assert stock['last'] == 701.08 and not stock.get('issue')
    if denied:
        assert 'callVolume' not in stock
    else:
        assert stock['callVolume'] == 500 and stock['putVolume'] == 700
        assert stock['callOI'] == 123 and stock['putOI'] == 456 and stock['callVolumeAt']
    client.stop_ticks(list(client.ticks))
    assert not client.samples

sample = worker['TradeSample']()
sample.since = 1
sample.quote(dict(bid=1, ask=1.02, bidAt=950, askAt=990))
sample.quote(dict(bid=.99, ask=1, bidAt=1020, askAt=1020))
for value in ['1;2;1000;2;1;true', '1;2;1000;2;1;true', '1.02;3.000;1001;5;1;true',
              '1.01;1;1002;6;1;true', '1;4;1030;10;1;true', '1;1;4000;11;1;true',
              '1;1;4999;12;1;false', '1;0;4999;12;1;true', 'nan;2;4999;13;1;true',
              '1;1;5001;14;1;true', '1;1;4999;2;1;true', 'invalid', None]:
    sample.receive(value, 5000)
out = sample.summary(5000)
assert out['prints'] == 5 and out['bid'] == [2, 20000] and out['ask'] == [7,70600]
assert out['unknown'] == [2,20100]
assert sample.summary(64000)['prints'] == 0
sample.quote(dict(bid=1, ask=1, bidAt=64000, askAt=64000))
sample.receive('1;1;64003;12;1;true', 64004)
assert sample.summary(64004)['unknown'] == [1,10000]

for deny in [False,True]:
    client=Fixture()
    client.denied=deny
    client.frozen=False
    client.future=True
    with contextlib.redirect_stdout(io.StringIO()) as captured:
        client.window(dict(symbol='QQQ', generation=7, mode=1, aggregate=True,
                           expiry='', center=0, first='20261214'))
    snapshot=json.loads(captured.getvalue().splitlines()[-1])
    extra=snapshot['comparisons']
    assert len(snapshot['contracts']) == 18 and len(client.active) == 22
    assert ('peer' not in extra) if deny else (extra['peer']['symbol']=='SPY' and extra['peer']['putVolume']==700)
    assert extra['C']['strike']==extra['P']['strike']==701
    assert extra['C']['expiry']=='20261215' and extra['P']['volume']==1111
    assert extra['C']['oi']==23 and extra['P']['oi']==45
    assert 'id' not in extra['C'] and 'id' not in extra.get('peer', {})
    client.stop_ticks(list(client.ticks))
    assert not client.samples and not client.active
