import './skip-content.css';

export function SkipContent(){
  function skip(){
    const main=document.querySelector('.main-shell main');
    if(!main)return;
    const target=main.querySelector('h1')||main;
    if(!target.hasAttribute('tabindex')){
      target.setAttribute('tabindex','-1');
      target.addEventListener('blur',()=>target.removeAttribute('tabindex'),{once:true});
    }
    target.focus({preventScroll:true});
    target.scrollIntoView({block:'nearest'});
  }
  return <button type="button" className="skip-content" onClick={skip}>Skip to main content</button>;
}
