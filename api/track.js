
import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ')
      ? authHeader.slice(7)
      : '';

    if (!token) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const { data: userData, error: authError } =
      await supabase.auth.getUser(token);

    if (authError || !userData?.user) {
      return res.status(401).json({ error: 'Invalid session' });
    }

    const { eventType, pagePath, referrer } = req.body || {};

    const allowedEvents = ['login', 'register', 'page_view', 'logout'];

    if (!allowedEvents.includes(eventType)) {
      return res.status(400).json({ error: 'Invalid event type' });
    }

    const userAgent = req.headers['user-agent'] || '';

    const country =
      req.headers['x-vercel-ip-country'] ||
      req.headers['cf-ipcountry'] ||
      null;

    let device = 'Desktop';

    if (/ipad|tablet/i.test(userAgent)) {
      device = 'Tablet';
    } else if (/mobile|android|iphone/i.test(userAgent)) {
      device = 'Mobile';
    }

    let browser = 'Other';

    if (/edg/i.test(userAgent)) browser = 'Edge';
    else if (/opr|opera/i.test(userAgent)) browser = 'Opera';
    else if (/firefox/i.test(userAgent)) browser = 'Firefox';
    else if (/chrome|crios/i.test(userAgent)) browser = 'Chrome';
    else if (/safari/i.test(userAgent)) browser = 'Safari';

    let trafficSource = 'Direct';

    if (referrer) {
      try {
        const host = new URL(referrer).hostname.toLowerCase();

        if (host.includes('facebook') || host.includes('fb.com')) {
          trafficSource = 'Facebook';
        } else if (host.includes('youtube') || host.includes('youtu.be')) {
          trafficSource = 'YouTube';
        } else if (host.includes('google')) {
          trafficSource = 'Google';
        } else if (host.includes('t.co') || host.includes('twitter') || host.includes('x.com')) {
          trafficSource = 'X / Twitter';
        } else if (host.includes('instagram')) {
          trafficSource = 'Instagram';
        } else {
          trafficSource = host;
        }
      } catch {
        trafficSource = 'Unknown';
      }
    }

    const { error: insertError } = await supabase
      .from('user_activity_logs')
      .insert({
        user_id: userData.user.id,
        event_type: eventType,
        page_path: typeof pagePath === 'string'
          ? pagePath.slice(0, 150)
          : null,
        country_code: country,
        device_type: device,
        browser,
        traffic_source: trafficSource
      });

    if (insertError) {
      console.error('Activity insert failed:', insertError.message);
      return res.status(500).json({ error: 'Could not save activity' });
    }

    return res.status(200).json({ success: true });

  } catch (error) {
    console.error('Activity API error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}
