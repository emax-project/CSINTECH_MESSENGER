import { memo, useEffect, useRef, useState } from 'react';
import SettingsContent, { type SettingsPanelProps } from './SettingsContent';
import AdminSection from './AdminSection';
import ToastProvider from '../../../components/ui/ToastProvider';
import UserAvatar from '../../../components/UserAvatar';

const personal = [
  ['account', '계정', '프로필과 연락처'], ['security', '보안', '비밀번호와 2차 인증'],
  ['notifications', '알림', '소리와 팝업 알림'], ['display', '화면', '테마와 색상'],
  ['chat', '채팅·상태', '상태 메시지와 내선번호'], ['files', '파일 저장', '다운로드 폴더'], ['about', '앱 정보', '버전과 업데이트'],
] as const;
const admin = [
  ['company', '회사 정보', '로그인 화면 회사명과 로고'], ['integrations', '업무 연동', '그룹웨어·메일·SSO'],
  ['security', '보안 정책', '화면 잠금과 인증 정책'], ['files', '파일·보관', '파일 전송과 보관 기간'],
  ['register', '사용자 등록', '사용자 추가와 CSV 등록'], ['org', '부서·직급', '조직과 표시 순서'], ['users', '사용자 관리', '계정과 권한'],
] as const;
const paths: Record<string, string> = {
 account: 'M20 21v-2a7 7 0 0 0-14 0v2 M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8',
 security: 'M12 3 3 7v5c0 5 9 9 9 9s9-4 9-9V7z M8 12l3 3 5-6',
 notifications: 'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9 M10 21h4',
 display: 'M12 3v2 M12 19v2 M3 12h2 M19 12h2 M5 5l2 2 M17 17l2 2 M5 19l2-2 M17 7l2-2 M16 12a4 4 0 1 0-8 0 4 4 0 0 0 8 0',
 chat: 'M21 11a9 9 0 0 1-9 9H3l2-5a9 9 0 1 1 16-4 M8 10h8 M8 14h5',
 files: 'M3 7V4h7l2 3h9v13H3z', about: 'M12 11v6 M12 7h.01 M21 12a9 9 0 1 0-18 0 9 9 0 0 0 18 0',
 company: 'M4 21V3h16v18 M8 7h1 M15 7h1 M8 11h1 M15 11h1 M10 21v-5h4v5',
 integrations: 'M10 14l4-4 M8 16l-2 2a4 4 0 0 1-6-6l4-4 M16 8l2-2a4 4 0 0 1 6 6l-4 4',
 register: 'M16 21v-2a6 6 0 0 0-12 0v2 M14 7a4 4 0 1 0-8 0 4 4 0 0 0 8 0 M20 8v6 M17 11h6',
 org: 'M9 3h6v5H9z M2 16h6v5H2z M16 16h6v5h-6z M12 8v4 M5 16v-4h14v4',
 users: 'M16 21v-2a6 6 0 0 0-12 0v2 M14 7a4 4 0 1 0-8 0 4 4 0 0 0 8 0 M18 4a4 4 0 0 1 0 8 M19 15a5 5 0 0 1 3 4v2',
};
function Icon({name}: {name: string}) { return <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name] || paths.display}/></svg>; }
function SettingsPanel(props: SettingsPanelProps) {
 const initial = window.location.hash.match(/preferences\/(personal|admin)\/([a-z]+)/);
 const [workspace, setWorkspace] = useState<'personal' | 'admin' | null>(() => props.standalone ? (initial?.[1] === 'admin' ? 'admin' : 'personal') : null);
 const [section, setSection] = useState(() => props.standalone ? (initial?.[2] || 'account') : 'account');
 const dialog = useRef<HTMLDialogElement>(null);
 const entries = workspace === 'admin' ? admin : personal;
 const selected = entries.find(item => item[0] === section) || entries[0];
 const open = (scope: 'personal' | 'admin', key: string) => {
 if (window.electronAPI?.openPreferencesWindow && !props.standalone) {void window.electronAPI.openPreferencesWindow(scope,key); return;}
 setSection(key); setWorkspace(scope);};
 useEffect(() => window.electronAPI?.onPreferencesNavigate?.(({scope,section: key}) => {setWorkspace(scope);setSection(key);}), []);
 useEffect(() => {if(workspace === 'admin' && !props.user?.isAdmin) setWorkspace('personal');}, [workspace,props.user?.isAdmin]);
 useEffect(() => {if (workspace && !dialog.current?.open) dialog.current?.showModal();}, [workspace]);
 const dark = props.isDark;
 const ink = dark ? '#f1f5f9' : '#20242c';
 const muted = dark ? '#a5b1c2' : '#777e89';
 const surface = dark ? '#202a39' : '#fff';
 return <div className="flex h-full min-h-0 flex-col" style={{color: ink, background: surface}}>
   {!props.standalone && <>
   <header className="px-6 py-5 text-lg font-semibold border-b border-slate-200/60">더보기</header>
   <div className="overflow-auto flex-1 p-6">
    <button onClick={() => open('personal', 'account')} className="w-full flex items-center gap-4 text-left rounded-2xl p-5" style={{background: dark ? '#2b3748' : '#f5f6f8'}}>
      <UserAvatar userId={props.user?.id || ''} name={props.user?.name || ''} avatarUrlPath={props.user?.avatarUrl} style={{width:56,height:56,borderRadius:16}}/>
      <span className="min-w-0 flex-1"><strong className="block text-xl truncate">{props.user?.name || '내 프로필'}</strong><span className="block mt-1 text-sm truncate" style={{color: muted}}>{props.user?.email}</span></span><span style={{color: muted}}>›</span>
    </button>
    <div className="grid grid-cols-3 gap-x-3 gap-y-7 py-9">
      {personal.filter(item => !['security','about'].includes(item[0])).map(([key,title]) => <button key={key} onClick={() => open('personal',key)} className="flex flex-col items-center gap-3 rounded-xl py-3 hover:bg-slate-400/10 focus-visible:outline-blue-500"><Icon name={key}/><span className="text-sm" style={{color: muted}}>{key === 'account' ? '환경설정' : title}</span></button>)}
      <button onClick={() => open('personal','security')} className="flex flex-col items-center gap-3 rounded-xl py-3 hover:bg-slate-400/10"><Icon name="security"/><span className="text-sm" style={{color: muted}}>보안</span></button>
    </div>
    {props.user?.isAdmin && <button onClick={() => open('admin','company')} className="w-full text-left flex items-center gap-4 rounded-xl border border-slate-300/50 p-5 hover:bg-slate-400/10"><Icon name="company"/><span className="flex-1"><strong className="block text-sm">관리자 설정</strong><span className="block mt-1 text-xs" style={{color: muted}}>회사 · 업무 연동 · 정책 · 조직과 사용자</span></span><span>›</span></button>}
    <div className="mt-8 border-t border-slate-300/40 pt-4 flex flex-col gap-2">
     <button onClick={() => open('personal','about')} className="flex items-center gap-3 py-3 text-sm"><Icon name="about"/>앱 정보<span className="ml-auto" style={{color: muted}}>ver. {props.appVersion || '웹'}</span><span>›</span></button>
     <button onClick={props.onLogout} className="text-left py-3 text-sm" style={{color: muted}}>로그아웃</button>
     {props.onQuit && <button onClick={props.onQuit} className="text-left py-3 text-sm" style={{color: muted}}>앱 종료</button>}
    </div>
   </div>
   </>}
   {workspace && <dialog ref={dialog} onCancel={() => props.standalone ? window.close() : setWorkspace(null)} onClose={() => {if(!props.standalone) setWorkspace(null);}} className="settings-workspace p-0 border-0 rounded-2xl shadow-2xl backdrop:bg-black/30" style={{width:props.standalone ? '100vw' : 'min(1040px, calc(100vw - 32px))',height:props.standalone ? '100dvh' : 'min(800px, calc(100dvh - 32px))',maxWidth:'none',maxHeight:'none',background:surface,color:ink}} aria-labelledby="settings-window-title">
     <div className="h-full flex flex-col">
      <header className="flex items-center border-b border-slate-300/40 px-6 py-4" style={props.standalone ? {WebkitAppRegion: 'drag'} as React.CSSProperties : undefined}><h2 id="settings-window-title" className="m-0 text-lg font-semibold">{workspace === 'admin' ? '관리자 설정' : '환경설정'}</h2><button autoFocus onClick={() => props.standalone ? window.close() : setWorkspace(null)} aria-label="설정 창 닫기" style={{WebkitAppRegion: 'no-drag'} as React.CSSProperties} className="ml-auto rounded-lg px-3 py-1 text-xl hover:bg-slate-400/10">×</button></header>
      <div className="flex flex-1 min-h-0 flex-col sm:flex-row">
       <nav aria-label="설정 분류" className="flex sm:flex-col gap-1 overflow-auto p-3 sm:w-48 sm:shrink-0 border-b sm:border-b-0 sm:border-r border-slate-300/30" style={{background:dark ? '#253142' : '#f6f7f9'}}>
        {entries.map(([key,title]) => <button key={key} aria-current={selected[0]===key ? 'page' : undefined} onClick={() => setSection(key)} className="whitespace-nowrap text-left rounded-lg px-4 py-3 text-sm" style={{background:selected[0]===key ? (dark ? '#344663' : '#e8eefc') : 'transparent',color:selected[0]===key ? (dark ? '#a5c0ff' : '#315bb8') : muted,fontWeight:selected[0]===key ? 600 : 400}}>{title}</button>)}
       </nav>
       <main className="flex-1 min-w-0 overflow-auto p-5 sm:p-8"><h3 className="m-0 text-xl font-semibold">{selected[1]}</h3><p className="mt-2 mb-7 text-sm" style={{color:muted}}>{selected[2]}</p>
        {workspace === 'admin' && props.user?.isAdmin ? <AdminSection key={selected[0]} isDark={dark} isNarrowLayout={props.isNarrowLayout} currentUserId={props.user.id} category={selected[0] as typeof admin[number][0]}/> : <SettingsContent {...props} section={selected[0]}/>}
       </main>
      </div>
     </div>
     <ToastProvider />
   </dialog>}
 </div>;
}
export default memo(SettingsPanel);
