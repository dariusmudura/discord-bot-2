import "@/App.css";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider } from "./contexts/AuthContext";
import Login from "./pages/Login";
import DashboardLayout from "./pages/DashboardLayout";
import Overview from "./pages/Overview";
import Settings from "./pages/Settings";
import CVs from "./pages/CVs";
import Leaves from "./pages/Leaves";
import Fines from "./pages/Fines";
import Trash from "./pages/Trash";
import ConnectedUsers from "./pages/ConnectedUsers";
import Members from "./pages/Members";
import Tasks from "./pages/Tasks";
import Attendance from "./pages/Attendance";
import Actions from "./pages/Actions";
import AccessApprovals from "./pages/AccessApprovals";

function App() {
  return (
    <div className="App">
      <BrowserRouter>
        <AuthProvider>
          <Routes>
            <Route path="/" element={<Navigate to="/dashboard" replace />} />
            <Route path="/login" element={<Login />} />
            <Route path="/dashboard" element={<DashboardLayout />}>
              <Route index element={<Overview />} />
              <Route path="cvs" element={<CVs />} />
              <Route path="leaves" element={<Leaves />} />
              <Route path="fines" element={<Fines />} />
              <Route path="settings" element={<Settings />} />
              <Route path="trash" element={<Trash />} />
              <Route path="users" element={<ConnectedUsers />} />
              <Route path="members" element={<Members />} />
              <Route path="tasks" element={<Tasks />} />
              <Route path="attendance" element={<Attendance />} />
              <Route path="actions" element={<Actions />} />
              <Route path="access-approvals" element={<AccessApprovals />} />
            </Route>
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
        </AuthProvider>
      </BrowserRouter>
    </div>
  );
}

export default App;
