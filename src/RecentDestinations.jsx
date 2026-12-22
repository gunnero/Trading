import {createContext,useContext,useRef} from 'react';

// This list belongs only to the mounted desk. Keep identifiers, never quotes,
// account data, trade amounts, or arbitrary URLs.
const Context=createContext(null);
export function RecentProvider({children}){
  const state=useRef(null);
  if(!state.current)state.current={
    rows:[],
    visit(id,contract){
      this.rows=[{id,contract},...this.rows.filter(item=>item.id!==id)].slice(0,12);
    },
    clear(){this.rows=[];}
  };
  return <Context.Provider value={state.current}>{children}</Context.Provider>;
}
export const useRecent=()=>useContext(Context);
