import "pretendard/dist/web/variable/pretendardvariable.css";
import "./style.css";
export const metadata = { title: "미션보드" };
export default function Layout({ children }) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
