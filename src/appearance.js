import {choices,normalizeColors} from './data/theme-colors.mjs';
import {useSyncExternalStore} from 'react';

const key = 'trading-desk.appearance';
const listeners = new Set();
const subscribe = listener => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const getTheme = () => document.documentElement.dataset.theme || 'light';
const printMedia = window.matchMedia('print');
const colorKey='trading-desk.colors.v1';
let colors=normalizeColors(null);
const getChartTheme = () => printMedia.matches ? 'print' : getTheme()+JSON.stringify(colors);
export const useColors=()=>useSyncExternalStore(subscribe,()=>colors);

function applyColors(){
  const root=document.documentElement;
  const index=getTheme()==='dark'?1:0;
  for(const [id,[,options]] of Object.entries(choices)){
    const value=printMedia.matches?null:options[colors[id]]?.[index];
    const apply=(key,alpha='')=>value?root.style.setProperty('--'+key,value+alpha):root.style.removeProperty('--'+key);
    apply(id);
    if(id==='primary')apply('primary-hover');
    if(id==='green')apply('chart-volume-up','42');
    if(id==='red')apply('chart-volume-down','48');
  }
  palettes.clear();
  notify();
}

function readColors(){
  try{colors=normalizeColors(JSON.parse(localStorage.getItem(colorKey)));}catch{colors=normalizeColors(null);}
  applyColors();
}
export function saveColors(value){
  colors=normalizeColors(value);
  try{localStorage.setItem(colorKey,JSON.stringify(colors));}catch{/* This visit only. */}
  applyColors();
}

function notify() {
  for (const listener of listeners) listener();
}

function applyTheme(value) {
  const theme = value === 'dark' ? 'dark' : 'light';
  if (document.documentElement.dataset.theme === theme) return;
  document.documentElement.dataset.theme = theme;
  applyColors();
}

export function initializeAppearance() {
  let saved;
  try { saved = window.localStorage.getItem(key); } catch { /* Storage can be disabled. */ }
  applyTheme(saved);
  readColors();
  printMedia.addEventListener('change', applyColors);
  window.addEventListener('storage', event => {
    if(event.key===colorKey||event.key===null)readColors();
    if (event.key === key || event.key === null) {
      try {
        if (event.storageArea === window.localStorage) applyTheme(window.localStorage.getItem(key));
      } catch { /* Keep the current appearance when storage is unavailable. */ }
    }
  });
}

export function setAppearance(theme) {
  applyTheme(theme);
  try { window.localStorage.setItem(key, getTheme()); } catch { /* The switch still works for this visit. */ }
}

export const useAppearance = () => useSyncExternalStore(subscribe, getTheme);

const palettes = new Map();
// Canvas renderers require resolved colors. Read the same CSS tokens as the desk once per theme.
export function useChartPalette() {
  const theme = useSyncExternalStore(subscribe, getChartTheme);
  if (!palettes.has(theme)) {
    const style = getComputedStyle(document.documentElement);
    const names = ['bg', 'panel', 'text', 'muted', 'border', 'primary', 'selection', 'green', 'red', 'amber',
      'on-primary', 'chart-grid', 'chart-axis', 'chart-estimate', 'chart-vwap', 'chart-ema', 'chart-volume-up', 'chart-volume-down'];
    palettes.set(theme, Object.fromEntries(names.map(name => [
      name.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase()), style.getPropertyValue('--' + name).trim()
    ])));
  }
  return palettes.get(theme);
}
