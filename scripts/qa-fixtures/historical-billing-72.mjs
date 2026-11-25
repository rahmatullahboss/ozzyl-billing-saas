/** Shared synthetic historical billing fixture. Only call in an explicitly disposable QA database. */
export async function fingerprintHistoricalBilling(c,omitShopAnchor=false){
    const out={};
    for(const table of ['users','shops','memberships','customers']){
      // Only the proven inert additive shop lock column is omitted. All
      // original fields remain in the historical fingerprint on both sides.
      const removed=omitShopAnchor&&table==='shops'?['g16_auth_lock_anchor']:[];
      const sql="SELECT count(*)::int AS n, md5(coalesce(string_agg((to_jsonb(t)-$1::text[])::text,'|' ORDER BY (to_jsonb(t)-$1::text[])::text),'')) AS hash FROM "+table+" t";
      out[table]=(await c.query(sql,[removed])).rows[0];
    }
    for(const [table,columns] of Object.entries({
      invoices:'id,shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,status,customer_id,customer_name,customer_phone,customer_address',
      invoice_lines:'id,shop_id,invoice_id,line_no,product_id,quantity,unit_price_minor,total_minor',
      invoice_payments:'id,shop_id,invoice_id,method,amount_minor',
      catalog_products:'id,shop_id,track_stock,stock_on_hand,reserved_pieces,unit_price_minor',
      stock_movements:'id,shop_id,product_id,kind,delta_pieces,before_pieces,after_pieces,invoice_line_id'
    })){
      const sql="SELECT count(*)::int AS n, md5(coalesce(string_agg(to_jsonb(t)::text,'|' ORDER BY to_jsonb(t)::text),'')) AS hash FROM (SELECT "+columns+" FROM "+table+") t";
      out[table]=(await c.query(sql)).rows[0];
    }
    return out;
}
export async function seedHistoricalBilling72(c){
      const user=(await c.query("INSERT INTO users(email,display_name,password_hash,email_verified_at) VALUES('migp0-a@example.invalid','Synthetic A','qa-no-login',now()) RETURNING id")).rows[0].id;
      const other=(await c.query("INSERT INTO users(email,display_name,password_hash,email_verified_at) VALUES('migp0-b@example.invalid','Synthetic B','qa-no-login',now()) RETURNING id")).rows[0].id;
      const a=(await c.query("INSERT INTO shops(slug,name,owner_user_id,active_until) VALUES('migp0-a','Synthetic Shop A',$1,now()+interval '10 days') RETURNING id",[user])).rows[0].id;
      const b=(await c.query("INSERT INTO shops(slug,name,owner_user_id,active_until) VALUES('migp0-b','Synthetic Shop B',$1,now()+interval '10 days') RETURNING id",[other])).rows[0].id;
      await c.query("INSERT INTO memberships(shop_id,user_id,role) VALUES($1,$2,'OWNER'),($3,$4,'OWNER')",[a,user,b,other]);
      for(const [shop,actor] of [[a,user],[b,other]]){
        const product=(await c.query("INSERT INTO catalog_products(shop_id,name,unit_price_minor,active,track_stock,stock_on_hand,reserved_pieces) VALUES($1,'Historical SKU',125,true,true,8,0) RETURNING id",[shop])).rows[0].id;
        await c.query("INSERT INTO stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason) VALUES($1,$2,$3,'INITIAL',10,0,10,'Legacy fixture')",[shop,product,actor]);
        const customer=(await c.query("INSERT INTO customers(shop_id,name,phone) VALUES($1,'Synthetic customer','+8801300000000') RETURNING id",[shop])).rows[0].id;
        const inv=(await c.query("INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,customer_id,customer_name,customer_phone) VALUES($1,1,$2,250,250,$3,'Synthetic customer','+8801300000000') RETURNING id",[shop,actor,customer])).rows[0].id;
        const line=(await c.query("INSERT INTO invoice_lines(shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor,product_id) VALUES($1,$2,1,'Historical SKU',2,125,250,$3) RETURNING id",[shop,inv,product])).rows[0].id;
        await c.query("INSERT INTO invoice_payments(shop_id,invoice_id,method,amount_minor) VALUES($1,$2,'CASH',250)",[shop,inv]);
        await c.query("INSERT INTO stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,invoice_line_id) VALUES($1,$2,$3,'SALE',-2,10,8,'Legacy fixture',$4)",[shop,product,actor,line]);
      }
}
