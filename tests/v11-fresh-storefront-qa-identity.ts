/** Strict identity check before legacy R08 financial/GRN fixtures reuse a fresh V11 PostgreSQL 18 database. */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';

export function assertV11FreshStorefrontQa(owner:URL,app:URL):void{
  assert.equal(process.env.OZZYL_V11_CORE_CONNECTED_FRESH_QA,'YES');
  assert.equal(process.env.OZZYL_STOREFRONT_FRESH_CLUSTER,'YES');
  assert.equal(process.env.NODE_ENV,'test');
  assert.equal(owner.protocol,'postgres:');
  assert.equal(owner.hostname,'127.0.0.1');
  assert.equal(owner.port,'55998');
  assert.equal(owner.username,'ozzyl_owner');
  assert.match(owner.pathname,/^\/ozzyl_billing_storefront_[a-f0-9]{24}$/);
  assert.equal(app.protocol,'postgres:');
  assert.equal(app.hostname,owner.hostname);
  assert.equal(app.port,owner.port);
  assert.equal(app.username,'ozzyl_app');
  assert.equal(app.pathname,owner.pathname);
  assert.ok(owner.password&&app.password,'QA credentials must be synthetic and nonblank');

  // Not merely a localhost port: require the precise owned disposable container.
  const label=spawnSync('docker',['inspect','-f',
    '{{index .Config.Labels "ozzyl.qa"}}','ozzyl-storefront-publish-fresh-qa'],
    {encoding:'utf8',timeout:5000});
  const port=spawnSync('docker',['port','ozzyl-storefront-publish-fresh-qa','5432/tcp'],
    {encoding:'utf8',timeout:5000});
  assert.equal(label.status,0,'Expected known disposable container');
  assert.equal(label.stdout.trim(),'storefront-publication-disposable');
  assert.equal(port.status,0,'Expected disposable PostgreSQL port binding');
  assert.equal(port.stdout.trim(),'127.0.0.1:55998');
}
