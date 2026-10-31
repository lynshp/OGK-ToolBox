import type { ControllerSnapshot } from "./controller-models";

type GuideGraphic = "release" | "controller" | "target" | "confirm" | "working" | "success" | "cancelled" | "error";
export function mappingGuideState(snapshot: ControllerSnapshot, restoring: boolean, pending = false, failed = false) {
  const km = snapshot.keyMapping;
  const phase = km?.phase ?? "Idle";
  const editing = phase === "Editing" && !restoring;
  const ready = editing && km?.capturePhase === "Controller" && km.revision > 0;
  let step = 0, graphic: GuideGraphic = "working", title = "正在准备手台", detail = "设备确认后自动继续。";
  if (phase === "Saving") {
    step = 3; title = "正在验证映射"; detail = "已提交，不能回滚。";
  } else if (phase === "Ending") {
    step = 3; title = "正在恢复输入"; detail = "设备确认后即可关闭。";
  } else if (restoring && phase !== "Idle") {
    title = "正在恢复默认"; detail = "无需操作键盘或鼠标。";
  } else if (editing && km) {
    if (km.capturePhase === "Target") {
      step = 2; graphic = "target"; title = "按下目标键"; detail = "在此浮窗内按键盘键或鼠标键。";
    } else if (km.capturePhase === "WaitingForRelease" && km.revision > 0) {
      step = 3; graphic = "release"; title = "松开刚才的按键"; detail = "手台和键鼠都松开后，本组才完成。";
    } else if (ready) {
      step = 1; graphic = "confirm"; title = "这一组已设置"; detail = "按下手台按键继续映射，或直接保存结束。";
    } else if (km.capturePhase === "Controller") {
      step = 1; graphic = "controller"; title = "按下一个手台按键"; detail = "选择你要修改的实体按键。";
    } else {
      graphic = "release"; title = "松开所有按键"; detail = "手台和键鼠都松开后自动继续。";
    }
  } else if (phase === "Idle" && !pending) {
    step = 3;
    const operation = snapshot.operation;
    if (failed || km?.error) {
      graphic = "error"; title = "映射未完成"; detail = "检查连接后重试。";
    } else if (operation?.status === "Verified" && (operation.name === "mapping-finish" || operation.name === "mapping-defaults")) {
      graphic = "success"; title = "映射已确认"; detail = "";
    } else if (operation?.status === "Verified" && operation.name === "mapping-start") {
      graphic = "cancelled"; title = "已取消映射"; detail = "本轮修改未写入。";
    } else {
      step = 0; graphic = "controller"; title = "准备开始映射"; detail = "选择实体键，再设置键鼠目标。";
    }
  }
  return { step, graphic, title, detail, ready, complete: graphic === "success" };
}

export function MappingStepOverview({ step, complete = false }: { step: number; complete?: boolean }) {
  return <ol className="mapping-step-overview" aria-label="映射步骤">
    {["松开按键", "选择实体键", "设置目标", "松开确认"].map((label, index) => <li key={label} className={index < step || complete ? "is-complete" : index === step ? "is-current" : ""} aria-current={index === step ? "step" : undefined}>
      <span aria-hidden="true">{index < step || complete ? <svg viewBox="0 0 16 16"><path d="m3 8 3 3 7-7" /></svg> : index + 1}</span><small>{label}</small>
    </li>)}
  </ol>;
}
