import {useState} from 'react';import {createRoot} from 'react-dom/client';
import {HomeworkTaskStatus} from '../../src/components/homework-task-status';
import {homeworkSummary} from '../../src/domain/homework-summary';
import type {HomeworkSnapshot} from '../../src/domain/homework';
import '../../src/app/globals.css';
import '../../src/app/homework.css';
import '../../src/app/study-design.css';
import '../../src/app/theme.css';
const date='2026-11-20';
function make():HomeworkSnapshot{return {date,status:'processed',pending:false,note:'',dates:[date],quota:{calls:0,limit:100},uploads:[{id:'synthetic-upload',date,kind:'homework',status:'failed',resolvedTaskId:'task',createdAt:'',subjects:[],aiMs:0,issues:[],note:'模拟识别失败',files:[{id:'f',name:'synthetic.jpg',size:1,stored:true,pages:[{id:'p1',number:1},{id:'p2',number:2}]}]}],report:{date,memoId:'m',updatedAt:'',uncertainties:[],unassigned:[],unclassified:[],familyNotes:[],tasks:[{id:'task',subject:'语文',title:'模拟作文誊写',requirement:'誊写作文',format:'written',coverage:'none',evidence:[],memoEvidence:[],missing:['未找到材料'],writtenCompletion:null,reviewActivity:null,schoolCompletionToken:'a'.repeat(64)}]}};}
function App(){const [snapshot,setSnapshot]=useState(make);const row=homeworkSummary(snapshot)!.rows[0];return <main className="study-shell"><div style={{maxWidth:900,margin:'auto',padding:16}}><h2>模拟作业清单</h2><p>{row.title} · {row.photo.text} · {row.activity.text}</p><HomeworkTaskStatus snapshot={snapshot} row={row} canManage allUploads={()=>{}} openFailedPages={()=>{}} onUpload={()=>{throw Error('must not request another upload')}} saved={async()=>{const state=await fetch('/qa/state').then(r=>r.json());if(state.queued)setSnapshot(s=>({...s,pending:true,uploads:s.uploads.map(u=>({...u,status:'queued'}))}));}}/></div></main>};createRoot(document.getElementById('root')!).render(<App/>);
