import Link from "next/link";
import type {ReactNode} from 'react';
import type {guildWarPanelView} from "../../lib/guild-war";
import {CollapseControls} from './collapse-controls';
import {DefenseTeamViewer} from "./defense-team-viewer";
import {warViewerTeams} from "../../lib/defense-viewer-data";
import {viewerElementName} from '../../lib/defense-viewer';
import {guildWarTowerElements} from '../../lib/guild-war-towers';
import type {GuildDefenseHistory} from '../../lib/guild-war-history';
import {defenseLink, GuildDefenseHistoryNav, WeeklyDefenseChanges, WeeklyDefenseScreen} from './guild-defense-history';
type War=ReturnType<typeof guildWarPanelView>;
type Teams=NonNullable<War>['savedConfigurations'][number]['teams'];
type Tower = NonNullable<NonNullable<War>['deployment']>['towers'][number];
const time=(s:string)=>new Date(s).toLocaleString("zh-TW",{timeZone:"Asia/Taipei",hour12:false});

function TowerHeading({label,code}:{label:string;code:number}){
  return <>{label}{guildWarTowerElements(code).map(element=>{
    const name=viewerElementName(element);
    return <span className="war-tower-element" data-element={element} title={`${name}屬性`} key={element}>{name}</span>;
  })}</>;
}

function WarTeams({teams,scope,retrievedAt,title,subtitle,titleBadge,embedded}:{teams:Teams;scope:string;retrievedAt:string;title:string;subtitle:string;titleBadge?:ReactNode;embedded?:boolean}){
 return <DefenseTeamViewer title={title} subtitle={subtitle} titleBadge={titleBadge} embedded={embedded} teams={warViewerTeams(teams,scope,retrievedAt)} combinedLabel="全部已取得的公會戰隊伍"/>;
}
function TowerScreenObservation({ observation }: { observation: NonNullable<Tower['screenObservation']> }) {
 return <>
   <p>遊戲畫面核對於 {time(observation.capturedAt)}。展開駐防者可查看位置、屬性和等級。角色名稱與裝備明細尚未取得。</p>
   {observation.defenders.map(defender=><details className="war-defender" key={defender.memberAlias} id={`defender-${defender.memberAlias}`}>
     <summary>
       <h3 className="war-defender-heading">
         <span className="war-defender-name">{defender.name}</span>
         <span className="war-defender-level" data-known="true">{defender.playerLevel.grade} Lv. {defender.playerLevel.level}</span>
       </h3>
       <small>{defender.visibleCharacters} 個位置</small>
     </summary>
     {defender.positions?.length ? <ol className="war-screen-positions" aria-label={`${defender.name} 的角色位置`}>
       {defender.positions.map(slot=><li key={slot.position}>
         <span className="war-screen-position-number">位置 {slot.position}</span>
         {slot.starting && <small className="war-screen-starter">先發</small>}
         <span className="war-tower-element" data-element={slot.element ?? undefined}
           title={slot.element ? `${viewerElementName(slot.element)}屬性` : "屬性未確認"}>
           {slot.element ? viewerElementName(slot.element) : "未確認"}
         </span>
         <strong>{slot.level === null ? "等級未確認" : `Lv. ${slot.level}`}</strong>
       </li>)}
     </ol> : <p>目前只有駐防者與角色位置總數。</p>}
   </details>)}
 </>;
}

export function GuildWarPanel({war,towerCode,history,q}:{war:War;towerCode?:string;history?:GuildDefenseHistory;q?:string}){
 if(!war&&!history?.screen)return <section className="reference-panel" id="defense"><h2>公會戰防禦</h2><p>此公會的十座塔配置尚未取得，無法判定哪些成員駐防。一般編隊與 PVP 防禦不列為公會戰防禦。</p></section>;
 const deployment=war?.deployment;
 const selected=deployment?.towers.find(t=>t.number!==null&&String(t.number)===towerCode)??deployment?.towers.find(t=>String(t.code)===towerCode)??deployment?.towers[0];
 const hasScreenObservations=deployment?.towers.some(t=>t.screenObservation);
 const version=history?.selected?.id;
 return <section className="reference-panel" id="defense" data-collapse-scope><h2>公會戰防禦</h2>
 {(history||deployment)&&<GuildDefenseHistoryNav history={history} publishedAt={deployment?.capturedAt} tower={towerCode} q={q}/>}
 {history?.screen?<WeeklyDefenseScreen history={history} towerCode={towerCode} q={q}/>:<><CollapseControls/>
 {deployment?<><p>第 {deployment.seasonNo} 期 · 第 {deployment.battleNo} 場 · {deployment.historicalContext?"歷史對手":"防禦"}配置快照。實際戰況可能已變更。</p><p className="war-deployment-summary">{hasScreenObservations?"已取得詳細配置":"已讀取"} {deployment.towers.filter(t=>t.readState==='success').length}／{deployment.towers.length} 座塔 · {deployment.uniqueHumanDefenders} 位真人駐防 · {deployment.unitCount} 角色 · {deployment.equippedCount.toLocaleString("zh-TW")} 件裝備。</p>
 <nav className="war-tower-grid" aria-label="選擇防禦塔">{deployment.towers.map(t=>{
   const changes=history?.comparison?.towers[t.code]?.changes.length;
   return <Link className="war-tower" aria-current={t.code===selected?.code?'page':undefined} key={t.code} href={defenseLink(String(t.number??t.code),version,q)}>
   <strong className="war-tower-heading"><TowerHeading label={t.label} code={t.code}/></strong>
   <span>{t.screenObservation?`已核對 ${t.screenObservation.defenders.length} 位駐防`:t.readState!=='success'?"尚未讀取":t.defenderCount!==null?`${t.defenderCount} 份防禦配置`:"內容未知"}</span>
   {Boolean(changes)&&<small className="war-tower-changed">{changes} 項變動</small>}
 </Link>})}</nav>
 {selected&&<section className="war-selected-tower">
   <h3 className="war-tower-heading"><TowerHeading label={selected.label} code={selected.code}/></h3>
   {history&&<WeeklyDefenseChanges history={history} tower={selected.code}/>}
   {selected.screenObservation?<TowerScreenObservation observation={selected.screenObservation}/>:selected.readState!=='success'?<p>此塔尚未讀取；不能判定為空塔。</p>:selected.defenders===null?<p>駐防內容未知。</p>:selected.defenders.length===0?<p>此次正常回應確認沒有駐防配置。</p>:selected.defenders.map((d,index)=>{
     const name=d.name||'名稱未知';
     const level=d.isAI?null:<span className="war-defender-level" data-known={Boolean(d.playerLevel)} title={d.playerLevel?'公會成員名單記錄的玩家等級':undefined}>
       {d.playerLevel?[d.playerLevel.grade,`Lv. ${d.playerLevel.level}`].filter(Boolean).join(' '):'等級尚未取得'}
     </span>;
     return <details open={index===0} className="war-defender" id={`defender-${d.memberAlias}`} key={d.memberAlias}>
       <summary>
         <h3 className="war-defender-heading">
           <span className="war-defender-name">{name}{d.isAI?'（AI 配置）':''}</span>
           {level}
         </h3>
         <small>{d.teams.reduce((n,t)=>n+t.units.length,0)} 角色</small>
       </summary>
       {d.withdrawal===true&&<p>回應標記此成員已退出，保留當次塔內配置。</p>}
       <WarTeams teams={d.teams} scope={`${selected.code}/${d.memberAlias}`} retrievedAt={d.retrievedAt} title={name} titleBadge={level} subtitle={`${selected.label} · ${d.isAI?'AI 配置':'公會戰防禦'}`} embedded/>
     </details>;
   })}
 </section>}
 </>:war?.overview?<><p>第 {war.overview.seasonNo} 期{war.overview.battleNo!==null?` · 第 ${war.overview.battleNo} 場`:""} · 塔總覽取得於 {time(war.overview.capturedAt)}。{war.overview.ageHours>0?`資料距今 ${war.overview.ageHours} 小時，戰況可能已變更。`:""}</p><p>已取得 {war.overview.towers.length} 座塔的識別；塔內駐防尚未取得，不能判定為空塔。</p><div className="war-tower-grid">{war.overview.towers.map(t=><div className="war-tower" key={t.code}><strong className="war-tower-heading"><TowerHeading label={t.label} code={t.code}/></strong><span>駐防尚未取得</span></div>)}</div></>:null}
 {war?.savedConfigurations.map(config=><details className="war-saved-configuration" key={config.alias}><summary>已儲存的個人防禦設定 · {config.teams.reduce((n,t)=>n+t.units.length,0)} 角色（部署未確認）</summary><p>取得於 {time(config.capturedAt)}。這份資料是個人已儲存設定，尚未核對實際駐防塔與成員，不計入已部署隊伍。</p><WarTeams teams={config.teams} scope={config.alias} retrievedAt={config.capturedAt} title="個人儲存的防禦設定" subtitle="部署尚未確認，不計入塔內駐防"/></details>)}
 </>}
 </section>;
}
