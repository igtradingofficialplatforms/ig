
import { createClient } from '@supabase/supabase-js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const supabaseUrl = process.env.SUPABASE_URL;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !serviceRoleKey) {
      return res.status(500).json({
        error: 'Server Supabase configuration is missing'
      });
    }

    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ')
      ? authHeader.slice(7)
      : '';

    if (!token) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false
      }
    });

    const { data: authData, error: authError } =
      await supabase.auth.getUser(token);

    if (authError || !authData?.user) {
      return res.status(401).json({ error: 'Invalid session' });
    }

    const { data: adminProfile, error: adminError } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', authData.user.id)
      .single();

    if (adminError || adminProfile?.role !== 'admin') {
      return res.status(403).json({ error: 'Admin access required' });
    }

    const { data: members, error: membersError } = await supabase
      .from('profiles')
      .select('id, email, display_name, virtual_balance, created_at')
      .order('created_at', { ascending: true });

    if (membersError) {
      console.error('Admin members query failed:', membersError.message);
      return res.status(500).json({ error: 'Could not load registered users' });
    }

    return res.status(200).json({ members: members || [] });

  } catch (error) {
    console.error('Admin members API error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}
