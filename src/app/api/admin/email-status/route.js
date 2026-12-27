import { NextResponse } from 'next/server';
import { verifyEmailConfig, sendMailMessage, BRAND } from '@/lib/email-service';
import { requireAdmin } from '@/lib/auth-server';

export async function GET(request) {
  try {
    const authResult = await requireAdmin(request);
    if (!authResult.ok) return authResult.response;

    const status = await verifyEmailConfig();
    return NextResponse.json(
      {
        status: status.success ? 'CONNECTED' : 'FAILED',
        ...status,
      },
      { headers: { 'Cache-Control': 'private, no-store, no-cache, must-revalidate' } }
    );
  } catch (error) {
    return NextResponse.json(
      { status: 'ERROR', error: error.message },
      { status: 500 }
    );
  }
}

export async function POST(request) {
  try {
    const authResult = await requireAdmin(request);
    if (!authResult.ok) return authResult.response;

    const body = await request.json().catch(() => ({}));
    const targetEmail = body.to || BRAND.email || 'houseofaviraorders@gmail.com';
    const status = await verifyEmailConfig();

    if (!status.configured) {
      return NextResponse.json({
        success: false,
        error: status.error || 'Email credentials missing.'
      }, { status: 400 });
    }

    const info = await sendMailMessage({
      fromName: 'House of Avira Test',
      to: targetEmail,
      subject: 'House of Avira — Email System Test',
      text: `This is a test email confirming that the House of Avira automated mail system (${status.provider}) is active and functioning properly.`,
      html: `
        <div style="font-family: Arial, sans-serif; padding: 24px; max-width: 500px; margin: 0 auto; background: #ffffff; border-radius: 8px; border: 1px solid #e0e0e0;">
          <h2 style="color: #000000; margin-top: 0;">HOUSE OF AVIRA</h2>
          <p style="color: #166534; font-weight: bold; font-size: 16px;">&#10003; Email System Verified Successfully</p>
          <p style="color: #444444; font-size: 14px; line-height: 1.6;">
            Your backend email service (${status.provider === 'resend' ? 'Resend API' : 'Gmail SMTP'}) is working properly. Automated order confirmations and shipping invoice bills are ready to send.
          </p>
          <hr style="border: none; border-top: 1px solid #eeeeee; margin: 20px 0;" />
          <p style="color: #888888; font-size: 12px; margin: 0;">
            Sender: ${status.user || BRAND.email}<br>
            Timestamp: ${new Date().toISOString()}
          </p>
        </div>
      `,
    });

    return NextResponse.json({
      success: true,
      provider: info.provider,
      messageId: info.messageId,
      recipient: targetEmail,
    });
  } catch (error) {
    console.error('Test email failed:', error);
    return NextResponse.json({
      success: false,
      code: error.code || 'UNKNOWN',
      error: error.message,
    }, { status: 500 });
  }
}
