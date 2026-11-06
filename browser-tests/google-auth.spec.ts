import {test,expect} from '@playwright/test';
import pg from 'pg';
import {randomUUID} from 'node:crypto';
import {config} from '../src/config.js';

test('Google Client ID login is opt-in, visible on mobile, and retains password fallback',async({page})=>{
  const db=new pg.Client({connectionString:config.ownerUrl});await db.connect();
  const old=(await db.query('SELECT google_client_id FROM platform_settings WHERE singleton_id=1')).rows[0].google_client_id;
  const demoId='1234567890-'+randomUUID().replaceAll('-','').slice(0,12)+'.apps.googleusercontent.com';
  try{
    await db.query('UPDATE platform_settings SET google_client_id=$1 WHERE singleton_id=1',[demoId]);
    await page.route('https://accounts.google.com/gsi/client',async route=>route.fulfill({
      status:200,contentType:'application/javascript',
      body:`window.google={accounts:{id:{
        initialize:function(options){window.googleOptions=options;},
        renderButton:function(element){const button=document.createElement('button');button.textContent='Continue with Google';button.setAttribute('aria-label','Continue with Google');element.appendChild(button);},
        disableAutoSelect:function(){}
      }}};`
    }));
    await page.goto('/login');
    await expect(page.getByRole('heading',{name:'লগইন করুন'})).toBeVisible();
    await expect(page.getByRole('button',{name:'Continue with Google'})).toBeVisible();
    await expect(page.getByRole('button',{name:'লগইন',exact:true})).toBeVisible();
    await page.getByRole('button',{name:'নতুন দোকান খুলুন'}).click();
    await expect(page.getByRole('heading',{name:'নতুন দোকান তৈরি করুন'})).toBeVisible();
    await expect(page.getByRole('button',{name:'Continue with Google'})).toBeVisible();
    await page.setViewportSize({width:390,height:844});
    await expect(page.getByRole('button',{name:'Continue with Google'})).toBeVisible();
    const overflows=await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+2);
    expect(overflows).toBe(false);
  }finally{
    await db.query('UPDATE platform_settings SET google_client_id=$1 WHERE singleton_id=1',[old]);
    await db.end();
  }
});
