import {test} from 'node:test';
import assert from 'node:assert/strict';
import {choices,normalizeColors} from '../src/data/theme-colors.mjs';

function luminance(hex){
  const [r,g,b]=hex.slice(1).match(/../g).map(x=>parseInt(x,16)/255)
    .map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
  return .2126*r+.7152*g+.0722*b;
}
test('each selectable shade has text contrast on its panel',()=>{
  for(const [,options] of Object.values(choices)){
    for(const [light,dark] of Object.values(options)){
      assert.ok((luminance('#faf8ff')+.05)/(luminance(light)+.05)>=4.5);
      assert.ok((luminance(dark)+.05)/(luminance('#24212e')+.05)>=4.5);
    }
  }
});
test('only known color roles and shade names can reach CSS',()=>{
  assert.deepEqual(normalizeColors({primary:'Ocean',red:'constructor',other:'red',green:['Lime']}),
    {primary:'Ocean',red:'',green:'',amber:''});
});
