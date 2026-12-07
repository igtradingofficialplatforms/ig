
import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  {
    auth: {
      autoRefreshToken: false,
      persistSession: false
    }
  }
);

export default async function handler(req, res) {
  if (req.method !== 'DELETE') {
    return res.status(405).json({
      error: 'Method not allowed'
    });
  }

  try {
    // Verify the current Admin session.
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ')
      ? authHeader.slice(7)
      : '';

    if (!token) {
      return res.status(401).json({
        error: 'Unauthorized'
      });
    }

    const {
      data: userData,
      error: authError
    } = await supabase.auth.getUser(token);

    if (authError || !userData?.user) {
      return res.status(401).json({
        error: 'Invalid session'
      });
    }

    const adminId = userData.user.id;

    // Verify Admin role directly from Supabase.
    const { data: adminProfile, error: adminError } =
      await supabase
        .from('profiles')
        .select('role')
        .eq('id', adminId)
        .maybeSingle();

    if (adminError || adminProfile?.role !== 'admin') {
      return res.status(403).json({
        error: 'Admin access required'
      });
    }

    // Validate target user ID.
    const targetUserId = String(
      req.body?.userId || ''
    ).trim();

    const uuidPattern =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    if (!uuidPattern.test(targetUserId)) {
      return res.status(400).json({
        error: 'Invalid user ID'
      });
    }

    // Admin cannot delete their own account.
    if (targetUserId === adminId) {
      return res.status(403).json({
        error: 'You cannot delete your own Admin account.'
      });
    }

    // Confirm that the target Auth account exists.
    const {
      data: targetAuth,
      error: targetAuthError
    } = await supabase.auth.admin.getUserById(targetUserId);

    if (targetAuthError || !targetAuth?.user) {
      return res.status(404).json({
        error: 'User account not found.'
      });
    }

    // Prevent deleting another Admin.
    const { data: targetProfile, error: targetProfileError } =
      await supabase
        .from('profiles')
        .select('role')
        .eq('id', targetUserId)
        .maybeSingle();

    if (targetProfileError) {
      return res.status(500).json({
        error: 'Could not verify target account role.'
      });
    }

    if (targetProfile?.role === 'admin') {
      return res.status(403).json({
        error: 'Admin accounts cannot be deleted here.'
      });
    }

    // Remove records that do not have ON DELETE CASCADE.
    const { error: cleanupError } = await supabase.rpc(
      'admin_prepare_user_deletion',
      {
        p_target_user_id: targetUserId
      }
    );

    if (cleanupError) {
      console.error('User cleanup failed:', cleanupError.message);

      return res.status(500).json({
        error: 'Could not prepare user data for deletion.'
      });
    }

    // Permanently delete the Supabase Auth account.
    const { error: deleteError } =
      await supabase.auth.admin.deleteUser(targetUserId);

    if (deleteError) {
      console.error('Auth deletion failed:', deleteError.message);

      return res.status(500).json({
        error: 'User data cleanup completed, but Auth deletion failed. Please investigate before retrying.'
      });
    }

    return res.status(200).json({
      success: true,
      message: 'User account permanently deleted.'
    });

  } catch (error) {
    console.error('Admin delete user API error:', error);

    return res.status(500).json({
      error: 'Internal server error'
    });
  }
}
