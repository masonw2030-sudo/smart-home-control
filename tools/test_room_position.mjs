// Run with node --test tools/test_room_position.mjs. No browser or hardware needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { webcrypto } from 'node:crypto';

// Load the planner's actual functions. Only the top-level UI bindings need stubs.
const source = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const { roomPlacement, validate } = runInNewContext(source + '\n({roomPlacement,validate})', {
  crypto: webcrypto, readLocal: () => null,
  document: { getElementById: () => ({}), querySelector: () => ({}),
    querySelectorAll: () => [], addEventListener() {} }
});
const room = Object.freeze({id:'1-1',name:'Study',x:-0.3,y:0.1,w:1.3,d:2.1,
  color:'#84afff',finish:'Boards',surface:'oak'});
const nextDoor = Object.freeze({...room,id:'1-2',name:'Hall',x:1});
const rooms = Object.freeze([room,nextDoor]);
const tryMove = (x,y) => roomPlacement(rooms,room,x,y);

test('position preview uses exact increments and does not modify the room', () => {
  const {next,issue,changed} = tryMove(-1,15);
  assert.equal(issue,'');
  assert.equal(changed,true);
  assert.deepEqual({...next},{...room,x:-0.4,y:1.6});
  assert.equal(tryMove(0,0).changed,false);
  assert.equal(tryMove(-5,-10).next.x,-0.8);
  assert.equal(tryMove(-5,-10).next.y,-0.9);
  assert.equal(room.x,-0.3);
});

test('shared edges and corners are valid, intersecting interiors are blocked', () => {
  assert.equal(tryMove(0,1).issue,'');
  assert.equal(tryMove(0,21).issue,'');
  assert.equal(tryMove(1,21).issue,'');
  assert.match(tryMove(1,20).issue,/Hall/);
  assert.match(tryMove(13,0).issue,/Hall/);
  assert.equal(tryMove(26,0).issue,'');
  assert.equal(roomPlacement([room],room,13,0).issue,'');
});

test('bounds are inclusive in both axes, including negative positions', () => {
  for (const sign of [-1,1]) {
    assert.equal(tryMove(sign*5000+3,sign*5000-1).issue,'');
    assert.match(tryMove(sign*5001+3,0).issue,/500/);
    assert.match(tryMove(0,sign*5001-1).issue,/500/);
  }
});

test('the preview agrees with saved-plan validation around all four walls', () => {
  for(let dx=-5; dx<=30; dx++)for(let dy=-23; dy<=23; dy++){
    const {next,issue}=tryMove(dx,dy);
    const plan={floors:[{id:'2-1',name:'Level',height:2.8,rooms:[next,nextDoor]}]};
    if(issue)assert.throws(()=>validate(plan),/overlap/);
    else assert.equal(validate(plan),plan);
  }
});
