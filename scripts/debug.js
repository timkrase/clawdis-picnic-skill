#!/usr/bin/env node

import PicnicClient from 'picnic-api';
import fs from 'fs';
import path from 'path';
import os from 'os';

const AUTH_FILE = path.join(os.homedir(), '.picnic-auth');

const EMAIL = process.env.PICNIC_EMAIL;
const PASSWORD = process.env.PICNIC_PASSWORD;
const COUNTRY = process.env.PICNIC_COUNTRY || 'DE';

async function getClient() {
  let authKey = null;
  if (fs.existsSync(AUTH_FILE)) {
    try {
      const cached = JSON.parse(fs.readFileSync(AUTH_FILE, 'utf8'));
      if (cached.authKey && cached.email === EMAIL) {
        authKey = cached.authKey;
      }
    } catch (e) {}
  }

  const client = new PicnicClient({
    countryCode: COUNTRY,
    authKey: authKey
  });

  if (!authKey) {
    const result = await client.login(EMAIL, PASSWORD);
    fs.writeFileSync(AUTH_FILE, JSON.stringify({
      authKey: result.authKey,
      email: EMAIL,
      timestamp: Date.now()
    }));
  }

  return client;
}

async function main() {
  const client = await getClient();
  const deliveries = await client.getDeliveries([]);
  
  console.log('Total deliveries:', deliveries.length);
  console.log('\nFirst delivery:');
  console.log(JSON.stringify(deliveries[0], null, 2));
  
  // Try to get one delivery detail using delivery_id
  if (deliveries.length > 0) {
    const d = deliveries[0];
    const detailId = d.delivery_id || d.id;
    console.log('\nTrying detail ID:', detailId);
    
    if (detailId) {
      try {
        const detail = await client.getDelivery(detailId);
        console.log('\nDetail orders:', detail.orders?.length || 0);
        if (detail.orders && detail.orders[0]) {
          console.log('First order items sample:');
          console.log(JSON.stringify(detail.orders[0].items?.slice(0, 2), null, 2));
        }
      } catch(e) {
        console.log('Detail error:', e.message);
      }
    }
  }
}

main();
