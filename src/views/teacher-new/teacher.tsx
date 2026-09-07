import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ConfigProvider } from "antd";
import zhCN from 'antd/locale/zh_CN';
import App from "./App.tsx";
import "./teacher.css";
import { installPortalSessionLifecycle } from '../../utils/portalSessionLifecycle';

const disposeSessionLifecycle = installPortalSessionLifecycle('teacher');
if (import.meta.hot) import.meta.hot.dispose(disposeSessionLifecycle);

createRoot(document.getElementById("root")!).render(
    <StrictMode>
        <ConfigProvider
            locale={zhCN}
            theme={{
                token: {
                    colorPrimary: "#0958d9",
                    colorPrimaryHover: "#003eb3",
                    colorInfo: "#1677ff",
                    colorLink: "#0958d9",
                    colorLinkHover: "#003eb3",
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
            <App />
        </ConfigProvider>
    </StrictMode>,
);
