export const SECTOR_ETF_SOURCE = 'https://www.ssga.com/us/en/intermediary/capabilities/equities/sector-investing/select-sector-etfs';

export const SECTOR_ETFS = [
  ['XLC', 'Communication Services'],
  ['XLY', 'Consumer Discretionary'],
  ['XLP', 'Consumer Staples'],
  ['XLE', 'Energy'],
  ['XLF', 'Financials'],
  ['XLV', 'Health Care'],
  ['XLI', 'Industrials'],
  ['XLB', 'Materials'],
  ['XLRE', 'Real Estate'],
  ['XLK', 'Technology'],
  ['XLU', 'Utilities'],
].map(([symbol, sector]) => ({id:`NYSEARCA:${symbol}`, exchange:'NYSEARCA', symbol, ticker:symbol, group:'FUND', sector}));

export const SECTOR_ETF_KEYS = new Set(SECTOR_ETFS.map(({id}) => id));
