// deepgramRoute.js
// Responsibility: Issue a Temporary Key for the frontend

const express = require('express');
const router = express.Router();

// Master Key (Long-lived key), exists only in the backend, NEVER expose to frontend
const DEEPGRAM_MASTER_KEY = process.env.DEEPGRAM_API_KEY ? process.env.DEEPGRAM_API_KEY.trim() : '';

// Cache Project ID to avoid refetching every time (Valid during Cloud Run instance life)
let cachedProjectId = null;

// Helper: Get Project ID
async function getProjectId() {
  if (cachedProjectId) return cachedProjectId;

  const resp = await fetch('[https://api.deepgram.com/v1/projects](https://api.deepgram.com/v1/projects)', {
    headers: { 'Authorization': `Token ${DEEPGRAM_MASTER_KEY}` }
  });

  if (!resp.ok) {
    const errorText = await resp.text();
    throw new Error(`Failed to get Project ID: ${resp.status} - ${errorText}`);
  }

  const data = await resp.json();
  if (!data.projects || data.projects.length === 0) {
    throw new Error('No projects found in your Deepgram account');
  }

  // Default: take the first project
  cachedProjectId = data.projects[0].project_id;
  console.log(`[Deepgram] Successfully obtained Project ID: ${cachedProjectId}`);
  return cachedProjectId;
}

/*
 * GET /token
 * Function: Generate a "disposable" temporary key and return it to the frontend
 */
router.get('/token', async (req, res) => {
  if (!DEEPGRAM_MASTER_KEY) {
    console.error('[ERROR] [deepgramRoute] DEEPGRAM_API_KEY is not set');
    return res.status(500).json({ error: 'Server configuration error' });
  }

  try {
    const projectId = await getProjectId();

    // Call Deepgram API to create a temporary key
    // time_to_live_in_seconds: 60s (Frontend just needs to establish WSS connection within this time)
    // scopes: Only 'usage:write' (Can only use speech recognition, cannot manage account)
    const createResp = await fetch(`https://api.deepgram.com/v1/projects/${projectId}/keys`, {
      method: 'POST',
      headers: {
        'Authorization': `Token ${DEEPGRAM_MASTER_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        comment: "Temporary key for browser client",
        scopes: ["usage:write"],
        time_to_live_in_seconds: 60
      })
    });

    if (!createResp.ok) {
      const err = await createResp.text();
      console.error('[Deepgram] Failed to create temp key:', err);
      throw new Error('Failed to create temporary key');
    }

    const keyData = await createResp.json();
    const tempKey = keyData.key;

    // Return the temp key to the frontend
    res.json({ key: tempKey });

  } catch (error) {
    console.error('[ERROR] [deepgramRoute]', error.message);
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;