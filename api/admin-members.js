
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

    // Load all Auth users to check email verification status
const authUsers = [];
let page = 1;
const perPage = 1000;

while (true) {
  const {
    data: authData,
    error: authUsersError
  } = await supabase.auth.admin.listUsers({
    page,
    perPage
  });

  if (authUsersError) {
    console.error('Auth users query failed:', authUsersError.message);
    return res.status(500).json({
      error: 'Could not load user verification status'
    });
  }

  const batch = authData?.users || [];
  authUsers.push(...batch);

  if (batch.length < perPage) break;

  page += 1;
}

const authUsersById = new Map(
  authUsers.map(user => [user.id, user])
);

const { data: profiles, error: membersError } = await supabase
  .from('profiles')
  .select('id, email, display_name, virtual_balance, created_at')
  .order('created_at', { ascending: true });

if (membersError) {
  console.error('Admin members query failed:', membersError.message);
  return res.status(500).json({
    error: 'Could not load registered users'
  });
}

const members = (profiles || []).map(member => {
  const authUser = authUsersById.get(member.id);
 const isVerified = Boolean(
  authUser?.email_confirmed_at || authUser?.confirmed_at
);

  return {
    ...member,
    email_verified: isVerified,
    verification_status: isVerified ? 'Verified' : 'Pending'
  };
});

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
