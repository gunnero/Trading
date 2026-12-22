// Light and dark pairs preserve the role of the color when themes change.
export const choices={
  green:['Positive',{Teal:['#00665d','#50dfcd'],Blue:['#105abe','#81c9ff'],Lime:['#426900','#b5de72']}],
  red:['Negative',{Coral:['#aa3522','#ffa68d'],Pink:['#a62470','#ffa2d5'],Orange:['#984100','#ffba76']}],
  amber:['Neutral',{Slate:['#4f5d73','#c2ccdd'],Gold:['#795100','#ffe097'],Violet:['#6a42a2','#d1b5ff']}],
  primary:['Accent',{Ocean:['#1553bd','#91caff'],Iris:['#5030ba','#b6adff'],Rose:['#a12260','#ffa6d5'],Mint:['#00685b','#80e9d1']}]
};
export function normalizeColors(value){
  return Object.fromEntries(Object.entries(choices).map(([id,[,options]])=>
    [id,typeof value?.[id]==='string'&&Object.hasOwn(options,value[id])?value[id]:'']));
}
