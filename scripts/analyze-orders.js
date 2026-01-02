#!/usr/bin/env node

import PicnicClient from 'picnic-api';
import fs from 'fs';
import path from 'path';
import os from 'os';

const AUTH_FILE = path.join(os.homedir(), '.picnic-auth');
const HISTORY_FILE = path.join(os.homedir(), '.picnic-history.json');
const PREFERENCES_FILE = path.join(os.homedir(), '.picnic-preferences.json');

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
    if (!EMAIL || !PASSWORD) {
      console.error('Error: PICNIC_EMAIL and PICNIC_PASSWORD must be set');
      process.exit(1);
    }
    const result = await client.login(EMAIL, PASSWORD);
    fs.writeFileSync(AUTH_FILE, JSON.stringify({
      authKey: result.authKey,
      email: EMAIL,
      timestamp: Date.now()
    }));
  }

  return client;
}

async function fetchAllOrders() {
  const client = await getClient();
  
  console.log('📦 Fetching order history...\n');
  
  const deliveries = await client.getDeliveries([]);
  console.log(`Found ${deliveries.length} deliveries\n`);
  
  const allProducts = [];
  let processed = 0;
  
  // Process recent deliveries (last 50 to avoid too many API calls)
  const recentDeliveries = deliveries.slice(0, 50);
  
  for (const delivery of recentDeliveries) {
    const deliveryId = delivery.delivery_id;
    const date = delivery.delivery_time?.start || delivery.creation_time;
    
    if (!deliveryId) continue;
    
    process.stdout.write(`\rProcessing ${++processed}/${recentDeliveries.length}...`);
    
    try {
      const details = await client.getDelivery(deliveryId);
      
      if (details.orders) {
        for (const order of details.orders) {
          if (order.items) {
            for (const orderLine of order.items) {
              // Extract articles from ORDER_LINE
              if (orderLine.items) {
                for (const article of orderLine.items) {
                  if (article.type === 'ORDER_ARTICLE' && article.id && article.name) {
                    const qty = article.decorators?.find(d => d.type === 'QUANTITY')?.quantity || 1;
                    allProducts.push({
                      id: article.id,
                      name: article.name,
                      price: orderLine.display_price || orderLine.price,
                      unit: article.unit_quantity,
                      quantity: qty,
                      date: date
                    });
                  }
                }
              }
            }
          }
        }
      }
      
      // Small delay to be nice to the API
      await new Promise(r => setTimeout(r, 100));
      
    } catch (e) {
      // Skip failed deliveries
    }
  }
  
  console.log(`\n\n✅ Extracted ${allProducts.length} product entries`);
  
  // Save raw history
  fs.writeFileSync(HISTORY_FILE, JSON.stringify(allProducts, null, 2));
  console.log(`Saved to ${HISTORY_FILE}`);
  
  return allProducts;
}

function analyzePreferences(products) {
  // Count product occurrences
  const productCounts = {};
  
  for (const p of products) {
    const key = p.id;
    if (!productCounts[key]) {
      productCounts[key] = {
        id: p.id,
        name: p.name,
        unit: p.unit,
        price: p.price,
        count: 0,
        totalQuantity: 0
      };
    }
    productCounts[key].count++;
    productCounts[key].totalQuantity += p.quantity;
  }
  
  // Sort by frequency
  const sorted = Object.values(productCounts).sort((a, b) => b.count - a.count);
  
  // Categorize products
  const categories = {
    milch: [],
    butter: [],
    brot: [],
    käse: [],
    eier: [],
    joghurt: [],
    aufschnitt: [],
    obst: [],
    gemüse: [],
    fleisch: [],
    getränke: [],
    süßes: [],
    tiefkühl: [],
    other: []
  };
  
  const categoryPatterns = {
    milch: /milch|milk|hafer.*drink|mandel.*drink|soja.*drink|oatly|alpro.*drink|h-milch|frischmilch|vollmilch/i,
    butter: /butter|margarine|rama|lätta|becel|streichfett/i,
    brot: /brot|brötchen|toast|croissant|baguette|semmel|ciabatta|laugenstange|aufbackbrötchen/i,
    käse: /käse|cheese|gouda|emmentaler|mozzarella|parmesan|feta|camembert|brie|scheiben/i,
    eier: /\beier\b|\beggs?\b|freiland.*ei|bio.*ei/i,
    joghurt: /joghurt|yogurt|skyr|quark|pudding|dessert/i,
    aufschnitt: /wurst|schinken|salami|aufschnitt|bacon|speck|mortadella|leberwurst|fleischwurst/i,
    obst: /apfel|banane|orange|birne|traube|beere|mango|ananas|kiwi|zitrone|limette|avocado|melone/i,
    gemüse: /tomate|gurke|paprika|zwiebel|karotte|salat|spinat|brokkoli|zucchini|kartoffel|pilz|champignon|lauch/i,
    fleisch: /hähnchen|huhn|chicken|rind|schwein|hack|filet|steak|schnitzel|gulasch/i,
    getränke: /wasser|saft|cola|limo|fanta|sprite|bier|wein|tee|kaffee|energy|sprudel|apfelschorle/i,
    süßes: /schokolade|schoko|keks|cookie|gummi|chips|snack|riegel|eis|bonbon/i,
    tiefkühl: /tiefkühl|tk|pizza|pommes|fischstäbchen|spinat.*tk/i
  };
  
  for (const product of sorted) {
    let categorized = false;
    for (const [cat, pattern] of Object.entries(categoryPatterns)) {
      if (pattern.test(product.name)) {
        categories[cat].push(product);
        categorized = true;
        break;
      }
    }
    if (!categorized) {
      categories.other.push(product);
    }
  }
  
  // Build preferences with top picks per category
  const preferences = {};
  for (const [cat, products] of Object.entries(categories)) {
    if (products.length > 0 && cat !== 'other') {
      preferences[cat] = {
        default: products[0],
        alternatives: products.slice(1, 5)
      };
    }
  }
  
  fs.writeFileSync(PREFERENCES_FILE, JSON.stringify(preferences, null, 2));
  console.log(`\n✅ Saved preferences to ${PREFERENCES_FILE}`);
  
  return { categories, preferences, topProducts: sorted.slice(0, 30) };
}

function showAnalysis(categories, preferences, topProducts) {
  console.log('\n' + '='.repeat(60));
  console.log('📊 DEINE EINKAUFSGEWOHNHEITEN');
  console.log('='.repeat(60));
  
  console.log('\n🏆 TOP 15 MEISTGEKAUFTE PRODUKTE:\n');
  topProducts.slice(0, 15).forEach((p, i) => {
    const price = p.price ? `€${(p.price / 100).toFixed(2)}` : '';
    console.log(`${(i+1).toString().padStart(2)}. ${p.name} (${p.count}x) ${price}`);
  });
  
  console.log('\n' + '-'.repeat(60));
  console.log('🏷️  STANDARD-PRODUKTE PRO KATEGORIE:\n');
  
  for (const [cat, prefs] of Object.entries(preferences)) {
    const emoji = {
      milch: '🥛', butter: '🧈', brot: '🍞', käse: '🧀', eier: '🥚',
      joghurt: '🥄', aufschnitt: '🥓', obst: '🍎', gemüse: '🥕',
      fleisch: '🍖', getränke: '🥤', süßes: '🍫', tiefkühl: '🧊'
    }[cat] || '📦';
    
    console.log(`${emoji} ${cat.toUpperCase()}`);
    console.log(`   → ${prefs.default.name}`);
    console.log(`     ID: ${prefs.default.id} | ${prefs.default.count}x gekauft`);
    if (prefs.alternatives.length > 0) {
      console.log(`     Alternativen: ${prefs.alternatives.map(a => a.name).slice(0,2).join(', ')}`);
    }
    console.log('');
  }
  
  console.log('='.repeat(60));
  console.log('✅ Jetzt weiß ich was du meinst mit "kaufe milch" etc.!');
  console.log('='.repeat(60));
}

async function main() {
  try {
    const products = await fetchAllOrders();
    
    if (products.length === 0) {
      console.log('No products found in order history');
      return;
    }
    
    const { categories, preferences, topProducts } = analyzePreferences(products);
    showAnalysis(categories, preferences, topProducts);
  } catch (e) {
    console.error('Error:', e.message);
    if (fs.existsSync(AUTH_FILE)) fs.unlinkSync(AUTH_FILE);
  }
}

main();
