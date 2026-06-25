import axios from "axios";

async function run() {
  try {
    const res = await axios.post("http://localhost:4001/api/auth/login", {
      email: "admin@emr.hospital",
      password: "Admin@1234"
    });
    console.log("LOGIN SUCCESS", Object.keys(res.data));
  } catch (err: any) {
    console.log("LOGIN FAILED", err.response?.data || err.message);
  }
}

run();
