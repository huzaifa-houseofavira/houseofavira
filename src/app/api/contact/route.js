import { NextResponse } from 'next/server';
import { sanitizeString, sanitizeEmail } from '@/lib/sanitize';
import { BRAND, sendMailMessage } from '@/lib/email-service';
import { escapeHtml } from '@/lib/shipping-bill';

export async function POST(request) {
  try {
    const rawBody = await request.json();
    const name = sanitizeString(rawBody.name, 100);
    const email = sanitizeEmail(rawBody.email);
    const projectInfo = sanitizeString(rawBody.projectInfo, 2000);
    const categories = Array.isArray(rawBody.categories) ? rawBody.categories.map(c => sanitizeString(c, 50)) : [];

    if (!name || !email || !projectInfo) {
      return NextResponse.json(
        { success: false, message: 'Name, email, and inquiry details are required.' },
        { status: 400 }
      );
    }

    const adminInbox = (process.env.ADMIN_NOTIFICATION_EMAIL || 'houseofavira@gmail.com').trim();
    const safeCategories = categories.length > 0 ? categories.join(', ') : 'None selected';

    await sendMailMessage({
      to: adminInbox,
      replyTo: email,
      subject: `NEW INQUIRY: Contact Form Submission from ${name}`,
      text: `NEW INQUIRY\n-----------------------------\nName: ${name}\nEmail: ${email}\nCategories: ${safeCategories}\n\nProject/Inquiry Info:\n${projectInfo}`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e0e0e0; border-radius: 8px; overflow: hidden;">
          <div style="background-color: #000000; padding: 20px; text-align: center;">
            <h1 style="color: #ffffff; margin: 0; font-size: 24px; letter-spacing: 2px;">NEW INQUIRY</h1>
          </div>
          <div style="padding: 30px; background-color: #ffffff;">
            <h2 style="color: #333333; margin-top: 0; border-bottom: 2px solid #f0f0f0; padding-bottom: 10px;">Contact Details</h2>
            <table style="width: 100%; border-collapse: collapse; margin-bottom: 25px;">
              <tr>
                <td style="padding: 10px 0; border-bottom: 1px solid #f0f0f0; width: 120px; color: #666666; font-weight: bold;">Name:</td>
                <td style="padding: 10px 0; border-bottom: 1px solid #f0f0f0; color: #333333;">${escapeHtml(name)}</td>
              </tr>
              <tr>
                <td style="padding: 10px 0; border-bottom: 1px solid #f0f0f0; color: #666666; font-weight: bold;">Email:</td>
                <td style="padding: 10px 0; border-bottom: 1px solid #f0f0f0;">
                  <a href="mailto:${escapeHtml(email)}" style="color: #000000; text-decoration: underline;">${escapeHtml(email)}</a>
                </td>
              </tr>
              <tr>
                <td style="padding: 10px 0; border-bottom: 1px solid #f0f0f0; color: #666666; font-weight: bold;">Categories:</td>
                <td style="padding: 10px 0; border-bottom: 1px solid #f0f0f0; color: #333333;">
                  <span style="background-color: #f5f5f5; padding: 4px 8px; border-radius: 4px; font-size: 14px;">
                    ${escapeHtml(safeCategories)}
                  </span>
                </td>
              </tr>
            </table>
            
            <h2 style="color: #333333; margin-top: 0; border-bottom: 2px solid #f0f0f0; padding-bottom: 10px;">Inquiry Details</h2>
            <div style="background-color: #f9f9f9; padding: 15px; border-radius: 4px; border-left: 4px solid #000000; color: #444444; line-height: 1.6; white-space: pre-wrap;">${escapeHtml(projectInfo).replace(/\n/g, '<br>')}</div>
          </div>
          <div style="background-color: #f5f5f5; padding: 15px; text-align: center; color: #888888; font-size: 12px;">
            Sent via ${BRAND.website} contact form.
          </div>
        </div>
      `,
    });

    return NextResponse.json({ success: true, message: "Email sent successfully!" });
  } catch (error) {
    console.error("Error sending email:", error);
    return NextResponse.json({ success: false, message: "Failed to send email." }, { status: 500 });
  }
}
