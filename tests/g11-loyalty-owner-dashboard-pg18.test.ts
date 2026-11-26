import test from 'node:test';
import assert from 'node:assert/strict';
import {Client} from 'pg';
import {loyaltyOwnerDashboardTx,balanceLoyaltyPointsTx} from
  '../src/g11-loyalty-repository.js';
const ready=process.env.G11_DASHBOARD_PG18_QA==='YES'&&process.env.NODE_ENV==='test';
const qaPort=process.env.AGENT5_G11_QA_PG_PORT??'55583';
if(!/^[1-9][0-9]{1,4}$/.test(qaPort)||Number(qaPort)>65535)
  throw Error('G11_DASHBOARD_QA_LOOPBACK_PORT_INVALID');
test('G11 dashboard: actual two-shop PostgreSQL18 aggregate equals exact per-customer balances',{
  skip:ready?false:'Requires isolated explicit G11_DASHBOARD_PG18_QA=YES PG18'
},async t=>{
  const client=new Client({connectionString:
    'postgresql://ozzyl_owner@127.0.0.1:'+qaPort+'/ozzyl_09l_realhttp_qa'});
  await client.connect();
  try{
    const shops=await client.query(`SELECT shop_id FROM memberships WHERE role='OWNER'
      AND active ORDER BY shop_id LIMIT 2`);
    assert.equal(shops.rowCount,2);
    for(const record of shops.rows){
      await t.test('shop '+String(record.shop_id).slice(0,8),async()=>{
        const shop=String(record.shop_id);
        const view=await loyaltyOwnerDashboardTx(client,shop);
        const ids=await client.query(`SELECT customer_id
          FROM g11_customer_memberships WHERE shop_id=$1`,[shop]);
        assert.equal(view.members.customers,String(ids.rowCount));
        let redeemable=0n,debt=0n;
        for(const member of ids.rows){
          const b=await balanceLoyaltyPointsTx(client,shop,String(member.customer_id));
          redeemable+=BigInt(b.availablePoints);debt+=BigInt(b.debtPoints);
        }
        assert.equal(view.points.available,redeemable.toString());
        assert.equal(view.points.debt,debt.toString());
        assert.match(view.points.earned,/^-?[0-9]+$/);
        assert.equal(JSON.stringify(view).includes('phone'),false);
        assert.equal(JSON.stringify(view).includes('email'),false);
      });
    }
  }finally{await client.end();}
});
