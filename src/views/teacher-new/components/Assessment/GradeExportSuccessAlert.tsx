import React from 'react';
import { Alert, Button } from 'antd';

export const GRADE_EXPORT_FILENAME = '成绩导出.csv';

interface GradeExportSuccessAlertProps {
    url: string;
    onClose: () => void;
}

const GradeExportSuccessAlert: React.FC<GradeExportSuccessAlertProps> = ({ url, onClose }) => (
    <Alert
        title="导出成功"
        description={(
            <span>
                点击 <a
                    href={url}
                    download={GRADE_EXPORT_FILENAME}
                    style={{ color: '#0958d9', textDecoration: 'underline' }}
                >此处</a> 下载文件。
                或者点击右侧按钮下载。
            </span>
        )}
        type="success"
        showIcon
        className="mb-6"
        closable
        onClose={onClose}
        action={(
            <Button
                type="primary"
                size="small"
                href={url}
                download={GRADE_EXPORT_FILENAME}
                aria-label="下载导出的成绩文件"
            >
                下载
            </Button>
        )}
    />
);

export default GradeExportSuccessAlert;
