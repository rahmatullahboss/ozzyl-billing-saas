import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildRosterBoard,rosterWindowDays,formatRosterMinutes} from '../shared/hr-roster-board.ts';
import type {BoardAssignment,BoardEmployee} from '../shared/hr-roster-board.ts';
const employees:BoardEmployee[]=[
  {id:'emp-a',name:'A',status:'active',joinDate:'2026-01-01'},
  {id:'emp-b',name:'B',status:'active',joinDate:'2026-12-13'},
  {id:'emp-c',name:'C',status:'inactive',joinDate:'2026-01-01'}
];
const morning={kind:'SHIFT',startMinute:480,endMinute:840,endDayOffset:0} as const;
const night={kind:'SHIFT',startMinute:1200,endMinute:480,endDayOffset:1} as const;
const off={kind:'OFF',startMinute:null,endMinute:null,endDayOffset:0} as const;
const a=(employeeId:string,date:string,shift:BoardAssignment['shift'],revision=1):BoardAssignment=>({employeeId,date,shift,revision});
test('seven days of valid dates across year boundary',()=>{
  assert.deepEqual(rosterWindowDays('2026-12-29'),[
    '2026-12-29','2026-12-30','2026-12-31','2027-01-01',
    '2027-01-02','2027-01-03','2027-01-04'
  ]);
});
test('planned matrix distinguishes not assigned from explicit off',()=>{
  const board=buildRosterBoard('2026-12-12',employees,[
    a('emp-a','2026-12-12',morning),a('emp-a','2026-12-13',off),
    a('emp-b','2026-12-13',night)
  ]);
  assert.equal(board.rows.length,2);
  assert.deepEqual(board.rows[0].cells.slice(0,3).map(x=>x.plannedMinutes),[360,0,0]);
  assert.equal(board.rows[0].cells[1].shift?.kind,'OFF');
  assert.equal(board.rows[0].cells[2].shift,null);
  assert.equal(board.rows[1].cells[0].shift,null);
  assert.equal(board.rows[1].plannedMinutes,720);
  assert.equal(board.totalPlannedMinutes,1080);
  assert.deepEqual(board.totals.slice(0,2).map(x=>[x.assigned,x.working,x.off,x.unassigned,x.plannedMinutes]),[
    [1,1,0,0,360],[2,1,1,0,720]
  ]);
});
test('overnight minutes remain attached to roster start date',()=>{
  const b=buildRosterBoard('2026-12-31',[employees[0]],[a('emp-a','2026-12-31',night)]);
  assert.equal(b.totals[0].plannedMinutes,720);
  assert.equal(b.totals[1].plannedMinutes,0);
  assert.equal(b.totals[1].unassigned,1);
});
test('no staff or assignments produces zero totals rather than invented shifts',()=>{
  const b=buildRosterBoard('2026-12-01',[],[]);
  assert.equal(b.rows.length,0);
  assert.deepEqual(b.totals.map(x=>x.assigned),Array(7).fill(0));
  assert.equal(b.totalPlannedMinutes,0);
});
test('rejects duplicated employee-date rows and invalid revision',()=>{
  for(const list of [[a('emp-a','2026-12-12',morning),a('emp-a','2026-12-12',off)],
                     [a('emp-a','2026-12-12',morning,0)]])
    assert.throws(()=>buildRosterBoard('2026-12-12',employees,list),RangeError);
});
test('rejects unknown employee, date outside window and invalid shift',()=>{
  for(const row of [a('foreign','2026-12-12',morning),
                    a('emp-a','2026-12-20',morning),
                    a('emp-a','2026-12-12',{kind:'SHIFT',startMinute:1200,endMinute:480,endDayOffset:0})])
    assert.throws(()=>buildRosterBoard('2026-12-12',employees,[row]),RangeError);
});
test('rejects invalid window bounds and calendar overflow',()=>{
  for(const count of [0,32,1.5])
    assert.throws(()=>rosterWindowDays('2026-12-11',count),RangeError);
  assert.throws(()=>rosterWindowDays('9999-12-30',7),RangeError);
  assert.throws(()=>rosterWindowDays('2026-02-30',7),RangeError);
});
test('rejects duplicate staff or assignment responses exceeding server bound',()=>{
  assert.throws(()=>buildRosterBoard('2026-12-12',[employees[0],employees[0]],[]),RangeError);
  const tooMany=Array.from({length:1001},(_,i)=>a('emp-a','2026-12-12',morning,i+1));
  assert.throws(()=>buildRosterBoard('2026-12-12',employees,tooMany),RangeError);
});

test('rejects roster assignments before employee joined',()=>{
  assert.throws(()=>buildRosterBoard('2026-12-12',employees,[a('emp-b','2026-12-12',morning)]),RangeError);
});

test('exact duration labels retain minute precision',()=>{
  assert.equal(formatRosterMinutes(1),'0h 1m');
  assert.equal(formatRosterMinutes(465),'7h 45m');
  assert.equal(formatRosterMinutes(1440),'24h 0m');
  for(const invalid of [-1,1.5,Infinity,NaN])
    assert.throws(()=>formatRosterMinutes(invalid),RangeError);
});
