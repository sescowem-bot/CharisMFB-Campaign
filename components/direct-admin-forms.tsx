 'use client';
import {useActionState} from 'react';
import {directAdminAction} from '@/app/admin/communications/actions';
export function DirectSettingsForm({settings}:{settings:{approval_required:boolean;email_enabled:boolean;sms_enabled:boolean;max_recipients:number;daily_recipient_limit?:number;email_preflight_required?:boolean}}){
 const [state,action,pending]=useActionState(directAdminAction,{});
 return <form action={action} className="admin-form"><input name="action" type="hidden" value="settings"/><h2>Sending settings</h2>
 <label><input type="checkbox" name="approval" defaultChecked={settings.approval_required}/> Require approval before sending</label>
 <label><input type="checkbox" name="email" defaultChecked={settings.email_enabled}/> Allow email communications</label>
 <label><input type="checkbox" name="sms" defaultChecked={settings.sms_enabled}/> Allow SMS communications (also requires live Termii configuration)</label>
 <label>Maximum recipients per campaign<input name="max_recipients" type="number" min={1} max={10000} defaultValue={settings.max_recipients}/></label>
 <label>Daily recipient limit<input name="daily_recipient_limit" type="number" min={500} max={10000} defaultValue={settings.daily_recipient_limit??10000}/></label>
 <label><input type="checkbox" name="email_preflight_required" defaultChecked={settings.email_preflight_required===true}/> Require preliminary email validation before sending</label>
 <p className="muted">Preliminary validation can be optional. Essential address, suppression, duplicate and delivery-time checks remain active. The daily limit is an application policy; your email provider may enforce a separate quota.</p>
 <button className="btn" disabled={pending}>Save communication policy</button>
 {state.error&&<p role="alert" className="feedback-error">{state.error}</p>}{state.success&&<p role="status" className="feedback-success">{state.success}</p>}
 </form>;
}
export function DirectProviderForm({provider,senders,current}:{provider:'sendbyte'|'resend'|'brevo';senders:{id:string;name:string;email:string}[];current?:{sender_id:string;enabled:boolean;priority:number}}){
 const [state,action,pending]=useActionState(directAdminAction,{});
 return <form className="admin-form" action={action}><input name="action" type="hidden" value="provider"/><input name="provider" type="hidden" value={provider}/>
 <h3>{provider==='sendbyte'?'SendByte':provider==='resend'?'Resend':'Brevo'}</h3>
 <label>Send emails from<select name="sender" required defaultValue={current?.sender_id||''}><option value="">Choose a verified sender</option>{senders.map(s=><option key={s.id} value={s.id}>{s.name} — {s.email}</option>)}</select></label>
 <label><input name="enabled" type="checkbox" defaultChecked={current?.enabled===true}/> Make this provider available for campaigns</label>
 <input type="hidden" name="priority" value="10"/>
 <button className="btn secondary" disabled={pending||!senders.length}>Save provider settings</button>
 {state.error&&<p role="alert" className="feedback-error">{state.error}</p>}{state.success&&<p role="status" className="feedback-success">{state.success}</p>}
 </form>;
}
export function DirectStaffForm({staff,rules}:{staff:{id:string;email:string}[];rules:{user_id:string;can_send:boolean}[]}){
 const [state,action,pending]=useActionState(directAdminAction,{});
 return <form className="admin-form" action={action}><input name="action" type="hidden" value="staff"/><h2>Staff sending access</h2>
 <p className="muted">Active staff may send by default within their authorised customer scope. Use this only to restrict individual staff.</p>
 <label>Staff member<select name="user" required defaultValue=""><option value="">Choose staff</option>{staff.map(s=><option key={s.id} value={s.id}>{s.email}</option>)}</select></label>
 <label>Access<select name="can_send" defaultValue="yes"><option value="yes">Allow sending</option><option value="no">Restrict sending</option></select></label>
 <button className="btn secondary" disabled={pending}>Save staff access</button>
 {state.error&&<p role="alert" className="feedback-error">{state.error}</p>}{state.success&&<p role="status" className="feedback-success">{state.success}</p>}
 <p className="muted">Currently restricted: {rules.filter(r=>!r.can_send).length} staff. A separate explicit denial in the role/permission system also takes effect.</p>
 </form>;
}

export function DirectHistoryStaffForm({staff,rules}:{staff:{id:string;email:string}[];rules:{user_id:string;can_manage_history?:boolean}[]}){
 const [state,action,pending]=useActionState(directAdminAction,{});
 return <form action={action} className="admin-form"><input name="action" type="hidden" value="history"/>
 <h3>Message history management</h3>
 <label>Staff member<select name="user" required defaultValue=""><option value="">Choose staff</option>{staff.map(s=><option key={s.id} value={s.id}>{s.email}{rules.find(r=>r.user_id===s.id)?.can_manage_history?' (permitted)':''}</option>)}</select></label>
 <label>Permission<select name="can_manage_history" defaultValue="no"><option value="no">No archive or delete access</option><option value="yes">Can archive and delete unsent drafts</option></select></label>
 <button className="btn secondary" disabled={pending}>Save permission</button>
 {state.error&&<p className="feedback-error" role="alert">{state.error}</p>}{state.success&&<p className="feedback-success" role="status">{state.success}</p>}
 </form>;
}

export function DirectEditorPreferenceForm({editor}:{editor:'lit-pigeon'|'legacy'}){
 const [state,action,pending]=useActionState(directAdminAction,{});
 return <form action={action} className="admin-form">
  <input name="action" type="hidden" value="editor"/>
  <h2>Campaign design workspace</h2>
  <p className="muted">Choose the visual editor that opens by default whenever staff create or continue an email campaign. This setting is managed here, not on the campaign page.</p>
  <label>Default email editor
   <select name="editor" defaultValue={editor}>
    <option value="lit-pigeon">Lit Pigeon visual designer (recommended)</option>
    <option value="legacy">Classic visual editor</option>
   </select>
  </label>
  <button className="btn" disabled={pending}>Save workspace preference</button>
  {state.error&&<p role="alert" className="feedback-error">{state.error}</p>}
  {state.success&&<p role="status" className="feedback-success">{state.success}</p>}
 </form>;
}
