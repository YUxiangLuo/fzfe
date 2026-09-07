import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App as AntdApp, ConfigProvider } from "antd";
import zhCN from 'antd/locale/zh_CN';
import App from "./App.tsx";
import "./admin.css"; // Ensure we have some base styles if needed, or create a new one
import { installPortalSessionLifecycle } from '../../utils/portalSessionLifecycle';

const disposeSessionLifecycle = installPortalSessionLifecycle('admin');
if (import.meta.hot) import.meta.hot.dispose(disposeSessionLifecycle);

createRoot(document.getElementById("root")!).render(
    <StrictMode>
        <ConfigProvider
            locale={zhCN}
            theme={{
                token: {
                    colorPrimary: "#0958d9",
                    colorPrimaryHover: "#003eb3",
                    colorPrimaryActive: "#002c8c",
                    colorInfo: "#1677ff",
                    colorLink: "#0958d9",
                    colorLinkHover: "#003eb3",
                    colorLinkActive: "#002c8c",
                    colorSuccess: "#52c41a",
                    colorSuccessText: "#237804",
                    colorSuccessBg: "#f6ffed",
                    colorWarning: "#faad14",
                    colorWarningText: "#874d00",
                    colorWarningBg: "#fffbe6",
                    colorError: "#cf1322",
                    colorErrorText: "#a8071a",
                    colorErrorBg: "#fff2f0",
                    colorInfoText: "#0958d9",
                    colorInfoBg: "#e6f4ff",
                    colorTextSecondary: "#595959",
                    colorTextTertiary: "#595959",
                    colorTextDescription: "#595959",
                    colorTextPlaceholder: "#595959",
                },
                components: {
                    Menu: {
                        itemColor: "#262626",
                        itemHoverColor: "#0958d9",
                        itemSelectedColor: "#0958d9",
                        subMenuItemSelectedColor: "#0958d9",
                    },
                },
            }}
        >
            <AntdApp>
                <App />
            </AntdApp>
        </ConfigProvider>
    </StrictMode>,
);
