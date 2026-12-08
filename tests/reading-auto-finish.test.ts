import assert from "node:assert/strict";
import test from "node:test";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {ReadingStore} from "../src/server/reading/store";
import type {Viewer} from "../src/domain/accounts";
const viewer:Viewer={id:"11111111-1111-4111-8111-111111111111",username:"reader",name:"模拟读者",role:"child"};
function fixture(){const dir=mkdtempSync(join(tmpdir(),"reading-finish-")),now=()=>Date.parse("2026-12-09T10:00:00+08:00"),store=new ReadingStore(dir,now);const book=store.addBook({title:"模拟书籍",totalPages:120},viewer.id);const save=(extra={})=>store.save({id:randomUUID(),version:0,bookId:book.id,date:store.today(),startPage:111,endPage:120,minutes:10,summary:"读到最后，主人公与朋友团聚。",separateSession:true,...extra},viewer);return{dir,now,store,book,save,close(){store.close();rmSync(dir,{recursive:true,force:true});}};}
test("last page automatically finishes sparse historical records without generating awards on reads",()=>{const f=fixture();try{
 const saved=f.save();assert.equal(saved.book.shelfStatus,"finished");assert.equal(saved.book.finishedAutomatically,true);assert.equal(saved.book.uniquePages,10);assert.equal(saved.book.furthestReadPage,120);assert.equal(saved.book.finishedOn,"2026-12-09");
 const before=f.store.db.prepare("SELECT * FROM ledger ORDER BY rowid").all();assert.equal(f.store.snapshot(viewer).stats.booksFinished,1);
 const again=new ReadingStore(f.dir,f.now);try{assert.equal(again.book(f.book.id).finished,true);}finally{again.close();}
 assert.deepEqual(f.store.db.prepare("SELECT * FROM ledger ORDER BY rowid").all(),before);
 // The result does not depend on a newly written finished flag or a data migration.
 assert.equal(f.store.db.prepare("SELECT finished FROM books WHERE id=?").get(f.book.id)?.finished,0);
 }finally{f.close();}});
test("editing or deleting the only terminal record recalculates automatic completion",()=>{const f=fixture();try{
 const first=f.save(),balance=f.store.balance();f.save({id:first.log.id,version:1,startPage:111,endPage:119});
 assert.equal(f.store.book(f.book.id).finished,false);assert.equal(f.store.snapshot(viewer).stats.booksFinished,0);
 const last=f.save();assert.equal(last.book.finished,true);f.store.removeLog(last.log.id,{version:last.log.version},viewer);
 assert.equal(f.store.book(f.book.id).finished,false);assert.equal(f.store.balance(),balance);
 }finally{f.close();}});
test("rereading retains completed evidence, while continuation follows the latest entry",()=>{const f=fixture();try{
 f.save({date:"2026-12-08"});f.save({startPage:1,endPage:8});const book=f.store.book(f.book.id);
 assert.equal(book.finished,true);assert.equal(book.furthestReadPage,120);assert.equal(book.lastReadPage,8);assert.equal(book.finishedOn,"2026-12-08");
 assert.throws(()=>f.store.setShelfStatus(book.id,"reading",viewer.id),/自动/);
 }finally{f.close();}});
test("total page changes and unknown totals recompute completion; manual finishes remain valid",()=>{const f=fixture();try{
 f.save();let b=f.store.book(f.book.id);const edit=(totalPages:number|null)=>{b=f.store.editBook(b.id,{title:b.title,author:b.author,isbn:b.isbn,publisher:b.publisher,totalPages,revision:b.revision},viewer.id);return b;};
 assert.equal(edit(130).finished,false);assert.equal(edit(null).finished,false);assert.equal(edit(120).finished,true);
 b=edit(130);f.store.setShelfStatus(b.id,"finished",viewer.id);assert.equal(f.store.book(b.id).finishedAutomatically,false);assert.equal(f.store.book(b.id).finished,true);
 }finally{f.close();}});

test("automatic finish date enters growth recaps and disappears when evidence is deleted",async()=>{
 const {HomeworkStore}=await import("../src/server/homework/store"),{PracticeStore}=await import("../src/server/practice/store"),{growthRecap}=await import("../src/server/practice/growth-recap");
 const f=fixture(),homework=new HomeworkStore(join(f.dir,"homework"));try{
  const p=new PracticeStore(homework,f.store),saved=f.save({date:"2026-12-08"});
  assert.equal(growthRecap(p,"2026-12-07","2026-12-09","week").reading.finished,1);
  assert.equal(growthRecap(p,"2026-12-01","2026-12-07","week").reading.finished,0);
  f.store.removeLog(saved.log.id,{version:1},viewer);assert.equal(growthRecap(p,"2026-12-01","2026-12-09","month").reading.finished,0);
 }finally{homework.close();f.close();}
});
