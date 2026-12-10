const express = require('express');
const pool = require('../config/database');
const router = express.Router();

router.get('/sitemap.xml', async (req, res) => {
  const base = `${req.protocol}://${req.get('host')}`;
  let products=[];
  try { const result=await pool.query("SELECT slug FROM products WHERE status='active'"); products=result.rows; } catch (_) {}
  const urls=[`${base}/`,`${base}/track`,`${base}/cart`,...products.map((p)=>`${base}/product/${p.slug}`)].map((url)=>`  <url><loc>${url}</loc></url>`).join('\n');
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`);
});

module.exports=router;
