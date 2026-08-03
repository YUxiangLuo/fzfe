import React from 'react';
import { Button } from 'antd';
import { DownOutlined, RightOutlined } from '@ant-design/icons';
import { REPORT_STATUS_COLORS } from '../../utils/gradeStatus';

interface GradeDetailToggleProps {
    expanded: boolean;
    onToggle: () => void;
}

/** Keeps the action readable on the light expanded-row background, including hover/focus. */
const GradeDetailToggle: React.FC<GradeDetailToggleProps> = ({ expanded, onToggle }) => (
    <Button
        type="link"
        size="small"
        onClick={onToggle}
        icon={expanded ? <DownOutlined /> : <RightOutlined />}
        aria-expanded={expanded}
        style={{ color: REPORT_STATUS_COLORS.submitted }}
    >
        {expanded ? '收起' : '详情'}
    </Button>
);

export default GradeDetailToggle;
