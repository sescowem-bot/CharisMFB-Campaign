'use client';
import {useActionState,useState} from 'react';
import {saveBrand} from '@/app/dashboard/actions';
type Brand={display_name?:string;tagline?:string;primary_color?:string;secondary_color?:string;website_url?:string;contact_email?:string;postal_address?:string;social_links?:Record<string,string>;email_header_enabled?:boolean};
export function CompanyBrandEditor({org,brand}:{org:string;brand:Brand|null}){
 const [state,action,pending]=useActionState(saveBrand,{});
 const [primary,setPrimary]=useState(brand?.primary_color||'#40239a');
 const [accent,setAccent]=useState(brand?.secondary_color||'#38ef92');
 const [displayName,setDisplayName]=useState(brand?.display_name||'');
 const [tagline,setTagline]=useState(brand?.tagline||'');
 return <form className="admin-form charis-brand-settings-form" action={action}><input type="hidden" name="organization_id" value={org}/><section className="charis-brand-settings-section"><h2>Company identity</h2><p className="muted">Business details used in official bank communications and customer contact information.</p>
 <label>Display name<input name="display_name" required minLength={2} maxLength={160} value={displayName} onChange={e=>setDisplayName(e.target.value)}/></label>
 <label>Tagline<input name="tagline" maxLength={240} value={tagline} onChange={e=>setTagline(e.target.value)}/></label><div className="charis-brand-identity-preview"><small>LIVE IDENTITY PREVIEW</small><strong>{displayName||'Charis Microfinance Bank'}</strong><span>{tagline||'Official bank communications'}</span></div>
 <h3>Contact & official links</h3><label>Website URL<input type="url" name="website_url" placeholder="Enter the official HTTPS website address" defaultValue={brand?.website_url||''}/></label>
 <label>Contact email<input type="email" name="contact_email" defaultValue={brand?.contact_email||''}/></label>
 <label>Official business postal address (required for campaign email)<textarea name="postal_address" rows={3} defaultValue={brand?.postal_address||''}/></label>
 <h3>Social links</h3><p className="muted">Add the official public links. You can choose which of these appear in each reusable email footer.</p>{(['facebook','whatsapp','instagram','linkedin','x','youtube','tiktok'] as const).map(key=><label key={key}>{key==='x'?'X (Twitter)':key[0].toUpperCase()+key.slice(1)}<input type="url" name={key} placeholder="https://" defaultValue={brand?.social_links?.[key]||''}/></label>)}
 </section><section className="charis-brand-settings-section"><h2>Campaign appearance</h2><p className="muted">These settings affect customer-facing campaign emails only. They do not change the dashboard or staff navigation.</p><label className="charis-brand-header-toggle"><input type="checkbox" name="email_header_enabled" defaultChecked={brand?.email_header_enabled===true}/> Show bank name heading at the top of campaign emails</label>
 <p className="muted">The heading is off by default. The display name above controls the wording whenever you enable it.</p>
 <p className="muted">Choose the colours used by new campaign email layouts. Existing saved campaign designs retain their own settings.</p>
 <div className="charis-brand-presets"><button type="button" onClick={()=>{setPrimary('#40239a');setAccent('#38ef92');}}><span className="charis-brand-swatch" style={{background:'#40239a'}}/><span className="charis-brand-swatch" style={{background:'#38ef92'}}/> Use official Charis palette</button></div>
 <div className="charis-brand-preview" aria-label="Brand colors preview"><span className="charis-brand-preview-bar" style={{background:primary}}/><span><strong>Charis customer communications</strong><small>Preview of your email brand colors</small></span><span className="charis-brand-preview-dot" style={{background:accent}}/></div>
 <div className="form-two"><label>Primary color<input type="color" name="primary_color" value={primary} onChange={e=>setPrimary(e.target.value)}/></label><label>Accent color<input type="color" name="secondary_color" value={accent} onChange={e=>setAccent(e.target.value)}/></label></div>
 </section><button className="btn" disabled={pending}>{pending?'Saving…':'Save company branding'}</button><p role="status">{state.error||state.success}</p><p className="muted">Your bank-approved logo, favicon and media library are managed below. Changes are saved securely to Supabase.</p></form>;
}
