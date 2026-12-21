import Link from 'next/link';
import Image from 'next/image';
import type {ReactNode} from 'react';
import {Activity,ArrowRight,Bell,CalendarClock,ClipboardCheck,FileText,Landmark,LayoutDashboard,Mail,Menu,Settings2,ShieldCheck,Users,UserPlus,Upload,Layers,Send,BookOpen,ShieldAlert} from 'lucide-react';
import {currentAccount} from '@/lib/auth/account';
import {currentVerifiedUser} from '@/lib/auth/current-user';
import {canSendDirect} from '@/lib/auth/direct-send-access';
import {SignOutForm} from '@/components/signout-form';
import {NavLink} from '@/components/nav-link';
import {SidebarSection} from '@/components/sidebar-section';
import {SidebarFocusToggle} from '@/components/sidebar-focus-toggle';

/** Permission-aware staff shell. Keep administrative tools outside ordinary staff menus. */
export async function WorkspaceShell({title,subtitle,actions,children}:{
  title:string;subtitle?:string;actions?:ReactNode;org?:string;admin?:boolean;children:ReactNode;
}) {
  const [account,verifiedUser]=await Promise.all([currentAccount(),currentVerifiedUser()]);
  const permitted=(key:string)=>account?.permissions?.includes(key)===true;
  const canAny=(...keys:string[])=>keys.some(permitted);
  const canAdmin=Boolean(account?.owner||account?.providerAdmin||canAny('staff.manage','access.manage','departments.manage','branches.manage','providers.manage','settings.manage','audit.view'));
  const forBank=(path:string)=>path; // Middleware injects the verified Charis organisation internally.
  const directAllowed=account?await canSendDirect(account.workspace.id):false;
  const canCommunicate=directAllowed||canAny('templates.manage','campaigns.view','campaigns.create','service_notices.view','service_notices.create','service_notices.approve','credit_reminders.view','credit_reminders.create');
  const canCredit=canAny('loans.view','loans.manage','loans.repayments','credit_reminders.view','credit_reminders.create','credit_reminders.approve','credit_reminders.queue','credit_reminders.dispatch','credit_followups.view','credit_followups.create','credit_followups.manage');
  const email=verifiedUser?.email||'';
  const initials=(email.split('@')[0]||'C').replace(/[^a-z0-9]/gi,'').slice(0,2).toUpperCase()||'C';
  return <div className="app">
    <input id="nav-toggle" type="checkbox" className="nav-toggle" aria-label="Toggle navigation"/>
    <label htmlFor="nav-toggle" className="nav-scrim" aria-hidden="true"/>
    <aside className="sidebar">
      <Link href="/dashboard" className="brand-lockup" aria-label="Charis Campaign Centre dashboard">
        <span className="charis-crisp-lockup">
          <Image src="/charis-official-mark.png" width={96} height={96} alt="" priority className="charis-crisp-symbol"/>
          <span className="charis-crisp-wordmark"><strong>Charis</strong><small>MICROFINANCE BANK LTD</small></span>
        </span>
        <span className="brand-product">Campaign Centre</span>
      </Link>
      <nav aria-label="Charis workspace navigation">
        <NavLink href="/dashboard"><LayoutDashboard size={18}/> Dashboard</NavLink>
        {directAllowed&&<NavLink href="/dashboard/communications/new"><Send size={18}/> Create Campaign</NavLink>}
        {canCommunicate&&<SidebarSection title="Campaigns" routes={['/dashboard/communications','/dashboard/communications/drafts','/dashboard/communications/suppressions','/dashboard/templates','/dashboard/footers']}>
          <NavLink href="/dashboard/communications" exact><Mail size={18}/> All Campaigns</NavLink>
          {directAllowed&&<><NavLink href="/dashboard/communications/drafts"><FileText size={18}/> Drafts</NavLink>{!permitted('customers.manage')&&<NavLink href="/dashboard/communications/suppressions"><ShieldAlert size={18}/> Suppressed Emails</NavLink>}</>}
          {permitted('templates.manage')&&<NavLink href={forBank('/dashboard/templates')}><FileText size={18}/> Design Templates</NavLink>}
          {directAllowed&&<NavLink href={`/dashboard/footers?org=${account?.workspace.id||''}`}><FileText size={18}/> Email Footers</NavLink>}
        </SidebarSection>}
        {canAny('customers.view','customers.manage')&&<SidebarSection title="Contacts" routes={['/dashboard/contacts','/dashboard/customers','/dashboard/imports','/dashboard/lists','/dashboard/segments','/dashboard/preferences','/dashboard/reports/deliverability']}>
          <NavLink href={permitted('customers.manage')?forBank('/dashboard/contacts'):'/dashboard/customers'}><Users size={18}/> All Contacts</NavLink>
          {permitted('customers.manage')&&<>
            <NavLink href={`${forBank('/dashboard/contacts')}#new-contact`} match="/dashboard/contacts/new"><UserPlus size={18}/> Add Contact</NavLink>
            <NavLink href={forBank('/dashboard/imports')}><Upload size={18}/> Import Contacts</NavLink>
            <NavLink href={forBank('/dashboard/lists')}><Layers size={18}/> Contact Groups</NavLink>
            <NavLink href="/dashboard/communications/suppressions"><ShieldAlert size={18}/> Suppressed Emails</NavLink>
            <NavLink href="/dashboard/reports/deliverability"><ShieldAlert size={18}/> Email deliverability</NavLink>
          </>}
        </SidebarSection>}
        {canCredit&&<SidebarSection title="Credit Operations" routes={['/dashboard/loans','/dashboard/credit-reminders','/dashboard/credit-followups']}>
          {canAny('loans.view','loans.manage','loans.repayments')&&<NavLink href="/dashboard/loans"><Landmark size={18}/> Loan Portfolio</NavLink>}
          {canAny('credit_reminders.view','credit_reminders.create','credit_reminders.approve','credit_reminders.queue','credit_reminders.dispatch')&&<NavLink href="/dashboard/credit-reminders"><CalendarClock size={18}/> Loan Reminders</NavLink>}
          {canAny('credit_followups.view','credit_followups.create','credit_followups.manage')&&<NavLink href="/dashboard/credit-followups"><ClipboardCheck size={18}/> Credit Follow-ups</NavLink>}
        </SidebarSection>}
        <SidebarSection title="Workspace" routes={['/dashboard/tasks','/dashboard/reports','/dashboard/insights','/dashboard/notifications','/dashboard/help']}>
          {canAny('reminders.view','reminders.create')&&<NavLink href={forBank('/dashboard/tasks')}><ClipboardCheck size={18}/> My Tasks</NavLink>}
          {(account?.owner||permitted('reports.view'))&&<NavLink href="/dashboard/reports"><FileText size={18}/> Campaign Reports</NavLink>}
          {(account?.owner||permitted('operations.view'))&&<NavLink href="/dashboard/insights"><Activity size={18}/> Operations Reports</NavLink>}
          <NavLink href="/dashboard/notifications"><Bell size={18}/> Notifications</NavLink>
          <NavLink href="/dashboard/help"><BookOpen size={18}/> Help & Guides</NavLink>
        </SidebarSection>
        {canAdmin&&<><div className="sidebar-label">Administration</div><NavLink href="/admin"><Settings2 size={18}/> Administration</NavLink><NavLink href="/admin/communications"><Mail size={18}/> Communication settings</NavLink></>}
      </nav>
      <div className="sidebar-foot">
        <Link className="user-card" href="/dashboard/profile" aria-label="View my profile and account permissions"><span className="avatar" aria-hidden="true">{initials}</span><div style={{minWidth:0}}><strong>My profile</strong><small>View account details</small></div></Link>
        <SignOutForm/>
      </div>
    </aside>
    <div className="main">
      <header className="topbar">
        <label htmlFor="nav-toggle" className="menu-btn" aria-label="Open navigation"><Menu size={20}/></label><SidebarFocusToggle/>
        <div className="crumbs"><Link href="/dashboard">Charis</Link><ArrowRight size={13} aria-hidden="true"/><span className="topbar-title">{title}</span></div>
        <div className="topbar-spacer"/><Link className="charis-top-help" href="/dashboard/help"><ShieldCheck size={15}/> Help</Link>

      </header>
      <main className="page" id="main">
        <div className="page-head"><div><h1>{title}</h1>{subtitle&&<p>{subtitle}</p>}</div>{actions&&<div className="actions" style={{marginTop:0}}>{actions}</div>}</div>

        {children}
      </main>
    </div>
  </div>;
}
