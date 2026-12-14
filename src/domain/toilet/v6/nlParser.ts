import type {AccessRestriction, FacilityKey, ToiletKind} from "./types";

export interface ParsedToiletNaturalInput {
    name?: string;
    description?: string;
    kinds?: ToiletKind[];
    restriction?: AccessRestriction;
    hasAccessibleToilet?: boolean;
    isSeparateStall?: boolean;
    isLocked?: boolean;
    unlockMethod?: string;
    isAlwaysOpen?: boolean;
    openingText?: string;
    facilities: Partial<Record<FacilityKey, boolean>>;
    matchedSummary: string[];
}

export function parseToiletNaturalText(raw: string): ParsedToiletNaturalInput {
    const text = raw.trim();
    const result: ParsedToiletNaturalInput = {
        facilities: {},
        matchedSummary: [],
    };
    if (!text) return result;

    const kinds = new Set<ToiletKind>();
    if (/无性别|中性|通用厕|第三卫生间|单间/.test(text)) kinds.add("allGender");
    if (/男厕|男生|男卫/.test(text)) kinds.add("male");
    if (/女厕|女生|女卫/.test(text)) kinds.add("female");
    if (/家庭|亲子|无障碍卫生间|无障碍厕|残卫|第三卫生间/.test(text)) kinds.add("familyAccessible");
    if (kinds.size > 0) {
        result.kinds = [...kinds];
        result.matchedSummary.push(`类型(${result.kinds.length})`);
    }

    if (/无无障碍|没有无障碍|不含无障碍/.test(text)) {
        result.hasAccessibleToilet = false;
        result.matchedSummary.push("无无障碍");
    } else if (/有无障碍|无障碍|残卫|轮椅/.test(text)) {
        result.hasAccessibleToilet = true;
        result.matchedSummary.push("有无障碍");
    }

    if (/单独隔间|独立单间|独立隔间/.test(text)) {
        result.isSeparateStall = true;
        result.matchedSummary.push("单独隔间");
    }

    if (/未上锁|不上锁|没锁|无需钥匙/.test(text)) {
        result.isLocked = false;
        result.matchedSummary.push("未上锁");
    } else if (/上锁|锁着|拿钥匙|领钥匙|刷卡|密码/.test(text)) {
        result.isLocked = true;
        result.matchedSummary.push("需解锁");
        const unlockMatch = text.match(/((?:联系|找|去)?(?:服务台|保安|工作人员|前台|客服)[^，,。；;\s]*|(?:拿钥匙|领钥匙|刷卡|扫码|输密码)[^，,。；;\s]*)/);
        if (unlockMatch) {
            result.unlockMethod = unlockMatch[1].trim();
        }
    }

    if (/仅顾客|消费|店内|顾客专用/.test(text)) {
        result.restriction = "customersOnly";
        result.matchedSummary.push("仅顾客");
    } else if (/票区内|站内|进站|检票|安检内|收费区/.test(text)) {
        result.restriction = "ticketedArea";
        result.matchedSummary.push("票区内");
    } else if (/私人|内部|员工/.test(text)) {
        result.restriction = "private";
        result.matchedSummary.push("私人区域");
    } else if (/公共|免费开放|对外开放/.test(text)) {
        result.restriction = "public";
        result.matchedSummary.push("公共开放");
    }

    if (/24\s*小时|全天开放|全天可用/.test(text)) {
        result.isAlwaysOpen = true;
        result.openingText = "24 小时开放";
        result.matchedSummary.push("24小时");
    } else {
        const timeRange = text.match(/(\d{1,2}[:：]\d{2}\s*[-~至到]\s*\d{1,2}[:：]\d{2})/);
        if (timeRange) {
            result.isAlwaysOpen = false;
            result.openingText = timeRange[1].replace(/：/g, ":");
            result.matchedSummary.push(`时段 ${result.openingText}`);
        }
    }

    const facilityPatterns: Array<{ key: FacilityKey; yes: RegExp; no?: RegExp; label: string }> = [
        {key: "parkingAllowed", yes: /可停车|能停车|允许停车|有停车场|方便停车/, no: /不可停车|不能停车|禁止停车/, label: "停车"},
        {key: "babyCare", yes: /母婴室|哺乳室/, no: /无母婴室|没有母婴室/, label: "母婴室"},
        {key: "changingTable", yes: /换尿布|尿布台|婴儿护理台/, label: "换尿布台"},
        {key: "adultChangingTable", yes: /成人护理床/, label: "成人护理床"},
        {key: "emergencyButton", yes: /紧急按钮|紧急呼叫|求助按钮/, label: "紧急按钮"},
        {key: "menstrualProducts", yes: /卫生巾|卫生用品|生理期用品/, label: "卫生用品"},
        {key: "shower", yes: /淋浴|可洗澡/, label: "淋浴"},
        {key: "dryer", yes: /烘手器|干手器/, label: "烘手器"},
        {key: "hook", yes: /挂钩/, label: "挂钩"},
        {key: "mirror", yes: /镜子|全身镜/, label: "镜子"},
        {key: "sink", yes: /洗手池|洗手台/, label: "洗手池"},
    ];

    for (const rule of facilityPatterns) {
        if (rule.no && rule.no.test(text)) {
            result.facilities[rule.key] = false;
            result.matchedSummary.push(`无${rule.label}`);
        } else if (rule.yes.test(text)) {
            result.facilities[rule.key] = true;
            result.matchedSummary.push(rule.label);
        }
    }

    // Extract leading location/place phrase before the first comma/space as suggested name
    const firstClause = text.split(/[，,。；;]/)[0]?.trim() || "";
    const cleanedName = firstClause
        .replace(/(男厕|女厕|无性别|无障碍卫生间|无障碍|有无障碍|可停车|能停车|24\s*小时|公共开放|仅顾客|票区内).*$/g, "")
        .trim();
    if (cleanedName.length >= 2) {
        result.name = cleanedName;
    } else if (firstClause.length >= 2 && firstClause.length <= 28) {
        result.name = firstClause;
    }

    const floorHint = text.match(/((?:负?[一二三四五六七八九十\d]+[楼层]|[BbFf]\d+|[1-9]F|服务台|出入口|地铁口|东侧|西侧|南侧|北侧)[^，,。；;]{0,16})/);
    if (floorHint) {
        result.description = floorHint[1].trim();
    }

    return result;
}
