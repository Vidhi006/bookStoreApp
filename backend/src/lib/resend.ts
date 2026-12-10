
import nodemailer from "nodemailer";

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[char];
  });

const createTransporter = () => {
  const user = process.env.GMAIL_USER;
  const password = process.env.GMAIL_APP_PASSWORD;

  if (!user || !password) {
    throw new Error("Gmail SMTP credentials are missing.");
  }

  return nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 587,
    secure: false,
    auth: {
      user,
      pass: password.replace(/\s/g, ""),
    },
  });
};

async function sendEmail(
  to: string,
  subject: string,
  html: string,
  text: string
) {
  let transporter: ReturnType<typeof nodemailer.createTransport>;
  try {
    transporter = createTransporter();
  } catch (error) {
    console.error("Email transport setup failed:", error);
    return {
      success: false,
      retryable: true,
      error: error instanceof Error ? error.message : "Unable to configure email delivery.",
    };
  }

  try {
    const result = await transporter.sendMail({
      from: `"BookHaven" <${process.env.GMAIL_USER}>`,
      to,
      subject,
      text,
      html,
    });

    const accepted = result.accepted.some((recipient) =>
      (typeof recipient === 'string' ? recipient : recipient.address).toLowerCase() ===
      to.toLowerCase()
    );
    if (!accepted) {
      return {
        success: false,
        retryable: true,
        error: 'The email server did not accept the recipient.',
      };
    }

    return { success: true };
  } catch (error) {
    console.error("Email sending failed:", error);
    const mailError = error as { code?: string; responseCode?: number };
    const retryableCodes = new Set([
      "ECONNECTION",
      "ECONNREFUSED",
      "ENOTFOUND",
      "EAUTH",
      "EENVELOPE",
    ]);
    const responseRejected =
      typeof mailError.responseCode === "number" &&
      mailError.responseCode >= 400 &&
      mailError.responseCode < 600;

    return {
      success: false,
      retryable: responseRejected || retryableCodes.has(mailError.code || ""),
      error:
        error instanceof Error
          ? error.message
          : "Unable to send email.",
    };
  }
}

export async function sendVerificationEmail(
  to: string,
  code: string,
  name?: string
) {
  const safeName = escapeHtml(name || "User");

  const subject = "Verify your BookHaven account";
  const text = `Hello ${name || "User"}, your BookHaven verification code is ${code}. It expires in 10 minutes.`;

  const html = `
    <div style="font-family: Arial, sans-serif; padding: 20px;">
      <h2>Welcome to BookHaven!</h2>
      <p>Hello ${safeName},</p>
      <p>Use the following OTP to verify your email address:</p>
      <h1 style="letter-spacing: 8px; color: #2563eb;">
        ${escapeHtml(code)}
      </h1>
      <p>This code expires in 10 minutes.</p>
      <p>If you did not create this account, you can ignore this email.</p>
      <p>Regards,<br/>BookHaven Team</p>
    </div>
  `;

  return sendEmail(to, subject, html, text);
}

export async function sendPasswordResetEmail(
  to: string,
  code: string,
  name?: string
) {
  const safeName = escapeHtml(name || "User");

  const subject = "Reset your BookHaven password";
  const text = `Hello ${name || "User"}, your BookHaven password reset code is ${code}. It expires in 10 minutes.`;

  const html = `
    <div style="font-family: Arial, sans-serif; padding: 20px;">
      <h2>Password Reset Request</h2>
      <p>Hello ${safeName},</p>
      <p>Use the following OTP to reset your password:</p>
      <h1 style="letter-spacing: 8px; color: #2563eb;">
        ${escapeHtml(code)}
      </h1>
      <p>This code expires in 10 minutes.</p>
      <p>If you did not request a password reset, you can ignore this email.</p>
      <p>Regards,<br/>BookHaven Team</p>
    </div>
  `;

  return sendEmail(to, subject, html, text);
}

export async function sendLowStockWishlistEmail(
  to: string,
  name: string,
  bookTitle: string,
  stock: number,
  bookUrl: string
) {
  const safeName = escapeHtml(name || "User");
  const safeBookTitle = escapeHtml(bookTitle);
  const safeBookUrl = escapeHtml(bookUrl);
  const copies = stock === 1 ? "Copy" : "Copies";
  const subject =
    stock === 0 ? `${bookTitle} is now out of stock` : `Hurry Up! Only ${stock} ${copies} Left!`;
  const stockMessage =
    stock === 0
      ? `The book ${bookTitle} from your wishlist has just gone out of stock.`
      : `The book ${bookTitle} from your wishlist is running low on stock. Only ${stock} ${stock === 1 ? "copy" : "copies"} are left!`;
  const text = `Hi ${name || "User"},\n\n${stockMessage}\n\n${stock > 0 ? "Order now before it goes out of stock." : "We will let you know if it becomes available again."}\n\nView the book: ${bookUrl}`;
  const html = `
    <div style="font-family: Arial, sans-serif; padding: 20px;">
      <h2>${stock === 0 ? "This book is now out of stock." : "Hurry up! This book is running low."}</h2>
      <p>Hi ${safeName},</p>
      <p>${stock === 0
        ? `The book <strong>${safeBookTitle}</strong> from your wishlist has just gone out of stock.`
        : `The book <strong>${safeBookTitle}</strong> from your wishlist is running low on stock. Only <strong>${stock}</strong> ${stock === 1 ? "copy" : "copies"} are left!`}</p>
      <p>${stock > 0 ? "Order now before it goes out of stock." : "We will let you know if it becomes available again."}</p>
      <p><a href="${safeBookUrl}">View ${safeBookTitle}</a></p>
      <p>Regards,<br/>BookHaven Team</p>
    </div>
  `;

  return sendEmail(to, subject, html, text);
}
