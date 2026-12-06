import {describe,it,expect,vi} from "vitest";
import {createScheduling,resolveLocal} from "../src/scheduling.js";
import {getEvent} from "../src/config.js";
const stamp=Date.parse("2026-12-06T15:00:00Z");
function harness(initial=null,favorites=[]){
  let schedule=initial,panel;const calls=[];
  const call=vi.fn(async(op,payload)=>{
    calls.push({op,payload});
    if(op==="status")return{schedule};
    if(op==="cancel_schedule"){schedule=null;return true;}
    if(op==="schedule"){if(schedule)return{ok:false,message:"Already scheduled"};schedule=payload;return{ok:true,schedule};}
    throw Error('unexpected op');
  });
  const show=async(_chat,text,markup)=>{panel={text,markup};};
  const ui=createScheduling({call,sendMessage:show,editMessage:async(chat,_msg,text,markup)=>show(chat,text,markup),answerCallback:vi.fn(),readList:async()=>favorites,now:()=>stamp});
  const press=async label=>{const buttons=panel.markup.inline_keyboard.flat();expect(buttons.every(b=>new TextEncoder().encode(b.callback_data).length<=64)).toBe(true);const button=buttons.find(b=>typeof label==='string'?b.text===label:label.test(b.text));expect(button,`Missing ${label}; got ${buttons.map(b=>b.text)}`).toBeTruthy();await ui.handle(1,1,'cb',button.callback_data);};
  return {ui,press,calls,get panel(){return panel},get schedule(){return schedule}};
}
describe("interactive scheduling",()=>{
  it("selects Atlanta date, time, city, venue, event, then confirms only once",async()=>{
    const h=harness();await h.ui.open(1);await h.press('Atlanta (Eastern)');await h.press('This Friday');await h.press('8 PM');await h.press(':00');await h.press('Atlanta');await h.press('Heretic');await h.press('Pup Night');
    expect(h.panel.text).toContain('Dec 11');expect(h.panel.text).toContain('8:00 PM');expect(h.schedule).toBe(null);await h.press('Confirm schedule');
    expect(h.schedule.at).toBe(Date.parse('2026-12-12T01:00:00Z'));expect(h.schedule.selection.currentUrl).toBe(getEvent('atlanta','heretic','pupnight').url);expect(h.calls.filter(c=>c.op==='schedule')).toHaveLength(1);
  });
  it("supports date navigation, London and favorites",async()=>{
    const h=harness(null,[{cityKey:'atlanta',venueKey:'atleagle',eventKey:'puptea'}]);await h.ui.open(1);await h.press('London (UK)');await h.press('Next 2 weeks');await h.press(/Dec 20/);await h.press('9 AM');await h.press(':15');await h.press('Favorites');await h.press(/Pup Tea/);await h.press('Confirm schedule');expect(h.schedule.at).toBe(Date.parse('2026-12-20T09:15:00Z'));
  });
  it("cancels drafts without modifying state",async()=>{const h=harness();await h.ui.open(1);await h.press('UTC');await h.press(/Tomorrow/);await h.press('Cancel draft');expect(h.schedule).toBe(null);expect(h.calls.every(c=>c.op==='status')).toBe(true);});
  it("requires confirmation before canceling an existing schedule",async()=>{const h=harness({at:stamp+3600000,selection:{cityKey:'atlanta',venueKey:'heretic',eventKey:'pupnight',currentLabel:'Pup Night'}});await h.ui.open(1);await h.press('Cancel scheduled redirect');expect(h.schedule).not.toBe(null);await h.press('Yes, cancel schedule');expect(h.schedule).toBe(null);});
  it("rejects invalid and past choices without scheduling",async()=>{const h=harness();await h.ui.open(1);await h.press('Atlanta (Eastern)');await h.press(/Today/);await h.press('1 AM');await h.press(':00');expect(h.panel.text).toContain('past');expect(h.schedule).toBe(null);await h.ui.handle(1,1,'cb','sc:zone:__proto__');expect(h.panel.text).toContain('invalid');});
  it("handles daylight saving gaps and repeated hours",()=>{
    expect(resolveLocal('20270314',2,30,'A')).toEqual([]);
    expect(resolveLocal('20271107',1,30,'A')).toEqual([Date.parse('2027-11-07T05:30:00Z'),Date.parse('2027-11-07T06:30:00Z')]);
    expect(resolveLocal('20270328',1,30,'L')).toEqual([]);
    expect(resolveLocal('20271031',1,30,'L')).toEqual([Date.parse('2027-10-31T00:30:00Z'),Date.parse('2027-10-31T01:30:00Z')]);
  });
});
