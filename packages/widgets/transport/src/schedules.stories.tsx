import en from "../locales/en.json";
import { catalogT } from "./catalog-t";
import {
  routeDetail,
  routeDetailExpired,
  scheduleList,
  scheduleListEmpty,
  scheduleListExpired,
} from "./samples";
import { RouteDetail, RoutePicker } from "./schedules";

const t = catalogT(en);
/** Monday 13:00 on the samples' pier. */
const NOW = Date.parse("2026-12-07T16:00:00Z");
export default {
  title: "Widgets/Transport/Timetables",
  component: RoutePicker,
};
export const List = {
  render: () => (
    <RoutePicker
      data={scheduleList}
      t={t}
      locale="en"
      selected="r-0123456789abcdef"
      onSelect={() => {}}
    />
  ),
};
export const ListEmpty = {
  render: () => (
    <RoutePicker
      data={scheduleListEmpty}
      t={t}
      locale="en"
      selected="r-0123456789abcdef"
      onSelect={() => {}}
    />
  ),
};
export const ListExpired = {
  render: () => (
    <RoutePicker
      data={scheduleListExpired}
      t={t}
      locale="en"
      selected="r-0123456789abcdef"
      onSelect={() => {}}
    />
  ),
};
export const Route = {
  render: () => <RouteDetail data={routeDetail} t={t} locale="en" now={NOW} />,
};
export const RouteExpired = {
  render: () => (
    <RouteDetail data={routeDetailExpired} t={t} locale="en" now={NOW} />
  ),
};
