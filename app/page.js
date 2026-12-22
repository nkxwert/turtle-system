import { cookies } from "next/headers";
import { validSession } from "./session";
import Board from "./Board";

export default async function Page() {
  const token = (await cookies()).get("admin")?.value;
  return <Board signedIn={validSession(token)} />;
}
