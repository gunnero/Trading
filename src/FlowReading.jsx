import {Component,createRef} from 'react';

// A quote can change the height of a contract warning above Flow or replace a
// whole panel with its unavailable state. Measure the *current* reading just
// before React changes the DOM. Never restore a saved scroll offset on a timer.
export class FlowReading extends Component {
  root=createRef();

  getSnapshotBeforeUpdate(previous){
    const {chain,records,samples,minutes,second}=this.props;
    if(document.hidden||previous.minutes!==minutes||
       previous.chain.symbol!==chain.symbol||previous.chain.listing!==chain.listing||
       previous.chain.expiry!==chain.expiry||
       (previous.chain===chain&&previous.records===records&&previous.samples===samples&&previous.second===second))return null;
    const root=this.root.current;
    const line=Math.min(200,innerHeight*.4);
    const bounds=root.getBoundingClientRect();
    if(bounds.top>line||bounds.bottom<=line||!bounds.height)return null;

    // Stay with the visible section, even while another panel above it grows.
    // Long panels can also change internally, e.g. when a timeline appears.
    let section=root.firstElementChild;
    for(const child of root.children){
      if(child.getBoundingClientRect().top>line)break;
      section=child;
    }
    const top=section.getBoundingClientRect().top;
    let anchor=section;
    // Anchor groups, never a particular ranked trade that can reorder.
    if(top<0){
      for(const block of section.querySelectorAll('.fv-body > *, .fv-timeline, .fv-map, .fv-sample, .fc-strikes')){
        const rect=block.getBoundingClientRect();
        if(rect.height&&rect.top>line)break;
        if(rect.height)anchor=block;
      }
    }
    return {section,top,anchor,y:anchor.getBoundingClientRect().top};
  }

  componentDidUpdate(previous,state,snapshot){
    if(!snapshot)return;
    const {section,top,anchor,y}=snapshot;
    // Native scroll anchoring may already have compensated. Correct only
    // residual movement before paint, without changing focus or horizontal pan.
    const shift=anchor.isConnected?anchor.getBoundingClientRect().top-y:
      section.getBoundingClientRect().top-top;
    if(Math.abs(shift)>=1)window.scrollBy({top:shift,behavior:'instant'});
  }

  render(){
    return <div ref={this.root} className="flow-view" id="flow-analysis">{this.props.children}</div>;
  }
}
