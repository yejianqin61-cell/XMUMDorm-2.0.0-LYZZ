/** 发码后一直留在页面上：写明发到哪个邮箱（学号填错能看出来），没收到去哪里找 */
export default function CodeSentHint({ email, isZh }) {
  if (!email) return null;
  return (
    <p role="status" className="break-words pl-0.5 text-xs font-medium leading-snug text-slate-600">
      {isZh ? `已发到 ${email}。没收到请看「垃圾邮件」和「其他」，并核对学号。` : `Sent to ${email}. Not there? Check Junk and Other, and check your student ID.`}
    </p>
  );
}
